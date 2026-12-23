import { findBusyConflicts, getTripHold } from "@/features/availability/queries/busy-time.reads";
import { findImportClashes } from "@/features/availability/queries/imported-events.reads";
import { clearExpiredHolds } from "@/features/availability/use-cases/busy-steps";
import { moveTripBoatBusy } from "@/features/availability/use-cases/move-trip-boat-busy";
import { busyWindow } from "@/features/availability/domain/busy-window";
import { NO_RELEASE } from "@/features/owner-payouts/domain/release";
import { reclaimFromPreviousOwnersFlow } from "@/features/owner-payouts/use-cases/reclaim-from-previous-owners.flow";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { RegionId } from "@/shared/domain/values";
import {
  assertNoHardViolations,
  RuleError,
  SlotTakenError,
  type RuleViolation,
} from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { charterFromRates, suggestedOwnerPayCents } from "@/shared/money";
import { checkBoatWindow } from "../domain/boat-rules";
import { NO_OWNER_ANSWER } from "../domain/confirmation";
import { getBoatRuleFacts, getTripBoats } from "../queries/trip-boats.reads";
import { updateTripBoat } from "../queries/trip-boats.writes";
import { getLines } from "../queries/trip-lines.reads";
import { retryReserve } from "./retry-reserve";
import {
  assertMayChangeTrip,
  assertOnTrip,
  assertOpenTrip,
  lockTripOfBoat,
  moneyNow,
  moveStage,
  recordAcceptedImportClashes,
  requireStaff,
  tripEvent,
} from "./trip-helpers";
import {
  boatsToRedraft,
  loadPricingBoats,
  offerWarnings,
  priceBoats,
  priceInputFromLines,
  rateCardFloor,
  tripOffer,
  writeOwnerPay,
  writePricedBoats,
  writePricedLines,
} from "./trip-pricing";
import { getOwnerAskFact } from "../queries/owner-asks.reads";
import { askAfterChange, tellOwnerOff } from "./owner-answer-steps";

/**
 * Moves a trip boat to another boat. The owner snapshot changes; after commit, money held by the
 * old owner is reclaimed.
 *
 * Needs trip:draft on a trip not booked yet, or trip:edit (assertMayChangeTrip),
 * on an open trip. The new boat's rules are checked (5.4)
 * and an imported clash warns (5.3). On a trip that holds its dates a taken
 * slot is refused first; the busy row then moves through the composite FK and
 * is rewritten for the new boat's turnaround. A new owner's pay is the new
 * boat's net for the length (none for a house boat, or until staff set it);
 * a sibling boat of the same owner keeps the owner pay staff set. The owner
 * must OK the trip again. With reprice the boat's charter and cleaning come
 * from the new boat; without, the amounts stay and only the labels follow
 * the new name. Rule 13 applies to the new lines: the discount rule, and
 * for Operations and brokers the new boat's rate as the floor (rateCardFloor).
 * The trip's code is worked out again on the new charter; one now under the
 * code's minimum is a warning, asked together with the others. A Confirmed
 * trip goes back to Reserved (6.4).
 */
export const swapTripBoat: UseCase<
  { tripBoatId: string; boatId: string; reprice: boolean; acknowledgeWarnings?: boolean },
  void
> = async (ctx, input) => {
  requireStaff(ctx, { trip: ["draft"] });
  const { trip, boats: locked, boat } = await lockTripOfBoat(ctx, input.tripBoatId);
  assertMayChangeTrip(ctx, trip);
  assertOpenTrip(trip);
  assertOnTrip(trip, boat);
  if (boat.boatId === input.boatId) return;
  const facts = (await getBoatRuleFacts(ctx.tx, [input.boatId])).get(input.boatId);
  if (!facts) {
    throw new RuleError([{ code: "NO_BOAT", message: "That boat doesn't exist.", hard: true }]);
  }
  const oldName =
    (await getTripBoats(ctx.tx, trip.id)).find((b) => b.id === boat.id)?.boatName ?? "The boat";

  const v: RuleViolation[] = checkBoatWindow({
    boat: facts,
    tripRegionId: trip.regionId as RegionId | null,
    startsAt: boat.startsAt,
    endsAt: boat.endsAt,
    guestCount: boat.guestCount,
    now: ctx.now,
    mode: "staff",
    instantBook: false,
  });
  const window = {
    boatId: facts.boatId,
    ...busyWindow(boat.startsAt, boat.endsAt, facts.turnaroundMinutes),
  };
  const hold = await getTripHold(ctx.tx, trip.id);
  if (hold !== null) {
    const taken = await findBusyConflicts(
      ctx.tx,
      [window],
      locked.map((b) => b.id),
      ctx.now
    );
    if (taken.length > 0) throw new SlotTakenError(taken, `${facts.name} is busy at that time.`);
  }
  const imported = await findImportClashes(ctx.tx, [window]);
  if (imported.length > 0) {
    v.push({
      code: "IMPORTED_CLASH",
      message: `${facts.name} is booked on another calendar at that time.`,
      hard: false,
    });
  }
  const fromRates = charterFromRates(facts.rates, boat.startsAt, boat.endsAt);
  if (input.reprice && fromRates === null) {
    v.push({
      code: "NO_RATE",
      message: `${facts.name} has no rate for a trip this long: swap without repricing, then price it.`,
      hard: true,
    });
  }
  const acknowledged = input.acknowledgeWarnings ?? false;
  // With a code on the trip, the new price below may add a warning: they're all asked there at once.
  assertNoHardViolations(v, acknowledged || trip.offerId !== null);

  // The row moves with the boat id (the composite FK cascades), and every row
  // blocks in the constraint: the new boat's lapsed holds go first. Other
  // trips' are logged after commit, so their trip rows aren't locked here.
  // The owner the boat leaves hears it's off; read before the swap (10.1 row 17).
  const before = await getOwnerAskFact(ctx.tx, boat.id);
  await clearExpiredHolds(ctx, [facts.boatId], trip.id);
  await updateTripBoat(ctx.tx, boat.id, {
    boatId: facts.boatId,
    ownerAccountId: facts.ownerAccountId,
    ...NO_OWNER_ANSWER,
    ...(facts.ownerAccountId !== boat.ownerAccountId ? NO_RELEASE : {}),
  });
  if (hold !== null) await moveTripBoatBusy(ctx, { tripBoatId: boat.id });
  await tripEvent(ctx, trip.id, {
    tripBoatId: boat.id,
    boatId: facts.boatId,
    type: EVENT_TYPES.BOAT_SWAPPED,
    summary: `${oldName} swapped for ${facts.name}`,
    before: { boatId: boat.boatId, ownerAccountId: boat.ownerAccountId },
    after: { boatId: facts.boatId, ownerAccountId: facts.ownerAccountId },
    data: { reprice: input.reprice, warnings: v.map((x) => x.code) },
  });
  await recordAcceptedImportClashes(ctx, trip.id, [
    { tripBoatId: boat.id, boatName: facts.name, clashes: imported },
  ]);

  // A new owner is paid the new boat's net (none for a house boat). The same
  // owner keeps the pay staff set; only pay never set is filled in.
  const ownerChanged = facts.ownerAccountId !== boat.ownerAccountId;
  const netPay = facts.ownerIsHouse
    ? null
    : suggestedOwnerPayCents({ isHouse: false, charter: fromRates });
  if (ownerChanged || (boat.ownerPaySetAt === null && netPay !== null)) {
    await writeOwnerPay(ctx, { ...boat, ownerAccountId: facts.ownerAccountId }, netPay, {
      byHand: false,
      boatName: facts.name,
      why: "boat swapped",
    });
  }

  const current = await getLines(ctx.tx, trip.id);
  const offer = await tripOffer(ctx, trip);
  if (current.some((l) => l.kind === "CHARTER" && l.tripBoatId === boat.id)) {
    // Boats staff haven't priced yet stay unpriced.
    const boats = boatsToRedraft(await loadPricingBoats(ctx, trip.id), current);
    const keep = priceInputFromLines(
      current,
      new Map(boats.map((b) => [b.row.id, b.boatName])),
      trip.serviceFeeBps,
      offer
    );
    // Without repricing the amounts stay, as a hand price: the old rate was the old boat's.
    const kept = keep.boats.find((b) => b.tripBoatId === boat.id)!.charter;
    const result = priceBoats(
      boats,
      current,
      {
        boats: [
          input.reprice
            ? { tripBoatId: boat.id, useRate: true, cleaningCents: facts.cleaningFeeCents }
            : {
                tripBoatId: boat.id,
                charterUnitCents: kept.unitCents,
                charterQuantity: kept.quantity,
              },
        ],
        addOns: keep.addOns,
        offer,
      },
      trip.serviceFeeBps,
      // Kept amounts are a price by hand: a broker can't keep one under the new boat's rate.
      { rateCardFloor: rateCardFloor(ctx) }
    );
    v.push(...offerWarnings(offer, current, result.lines));
    await writePricedLines(ctx, trip, result.lines, {
      was: current,
      data: { why: "boat swapped" },
    });
    await writePricedBoats(ctx, boats, result.boats, "boat swapped");
  }
  assertNoHardViolations(v, acknowledged);

  if (trip.stage === "CONFIRMED") {
    const { money } = await moneyNow(ctx, trip.id);
    await moveStage(ctx, trip, "RESERVED", {
      receivedCents: money.receivedCents,
      summary: "Back to Reserved: a boat changed (confirm it with its owner)",
    });
  }
  if (ownerChanged) ctx.after(() => reclaimFromPreviousOwnersFlow([boat.id]));
  const booked = trip.stage === "RESERVED" || trip.stage === "CONFIRMED";
  if (before && before.ownerAccountId !== facts.ownerAccountId) {
    await tellOwnerOff(ctx, before, { dropped: true, booked });
  }
  // The new boat's owner is asked, or its OK recorded on its own (PORTALS 7.2.3).
  await askAfterChange(ctx, trip.id, [
    { tripBoatId: boat.id, changed: null, wasAsked: before?.ownerAskedAt != null },
  ]);
  await retryReserve(ctx, trip.id);
};
