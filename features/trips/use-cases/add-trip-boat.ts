import { getTripHold } from "@/features/availability/queries/busy-time.reads";
import { findImportClashes } from "@/features/availability/queries/imported-events.reads";
import { holdTripDates } from "@/features/availability/use-cases/hold-trip-dates";
import { busyWindow } from "@/features/availability/domain/busy-window";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { RegionId } from "@/shared/domain/values";
import { assertNoHardViolations, RuleError, type RuleViolation } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { charterFromRates } from "@/shared/money";
import { checkBoatWindow } from "../domain/boat-rules";
import { getBoatRuleFacts } from "../queries/trip-boats.reads";
import { insertTripBoat, lockTripBoats } from "../queries/trip-boats.writes";
import { getLines } from "../queries/trip-lines.reads";
import { lockTrip, updateTrip } from "../queries/trips.writes";
import type { TripBoatInput } from "../trip.types";
import {
  assertMayChangeTrip,
  assertOpenTrip,
  cancelCheckouts,
  moneyNow,
  moveStage,
  recordAcceptedImportClashes,
  requireStaff,
  tripEvent,
} from "./trip-helpers";
import {
  boatsToRedraft,
  loadPricingBoats,
  priceBoats,
  priceInputFromLines,
  tripOffer,
  writePricedBoats,
  writePricedLines,
} from "./trip-pricing";
import { assertDueNotAfterTrip, dueDateGuard } from "./due-date-guard";
import { askAfterChange } from "./owner-answer-steps";

/**
 * Adds a boat to the trip, holding its dates like the others.
 *
 * Needs trip:draft on a trip not booked yet, or trip:edit (assertMayChangeTrip),
 * on an open trip. The boat's rules are checked (5.4, staff
 * warnings) and an imported clash warns (5.3; an accepted one is logged); all
 * the trip's boats are in one region (7.2). Open checkouts are cancelled:
 * they were for the trip without this boat. The new boat then takes the
 * trip's current hold: TRIP on a booked trip, the live quote hold (or a
 * clearing payment's) on a Quoted one (a taken slot is refused). A Confirmed
 * trip goes back to Reserved until the new boat is confirmed (6.4). On a
 * priced trip the boat is priced from its rates when it has one (charter,
 * cleaning, owner pay from the net), within the discount rule (rule 13), and
 * the trip's code is worked out again on every charter; otherwise staff price
 * it. Without pay later (Operations, or a broker on
 * their own trip), an earlier boat that leaves the due-date override after
 * the trip's new first day is refused, and nothing is saved (due-date-guard).
 */
export const addTripBoat: UseCase<
  { tripId: string; boat: TripBoatInput; acknowledgeWarnings?: boolean },
  { tripBoatId: string }
> = async (ctx, input) => {
  requireStaff(ctx, { trip: ["draft"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertMayChangeTrip(ctx, trip);
  assertOpenTrip(trip);
  const locked = await lockTripBoats(ctx.tx, trip.id);
  const facts = (await getBoatRuleFacts(ctx.tx, [input.boat.boatId])).get(input.boat.boatId);
  if (!facts) {
    throw new RuleError([{ code: "NO_BOAT", message: "That boat doesn't exist.", hard: true }]);
  }
  const tripRegionId = (trip.regionId as RegionId | null) ?? facts.regionId;
  const v: RuleViolation[] = checkBoatWindow({
    boat: facts,
    tripRegionId,
    startsAt: input.boat.startsAt,
    endsAt: input.boat.endsAt,
    guestCount: input.boat.guestCount,
    now: ctx.now,
    mode: "staff",
    instantBook: false,
  });
  const imported =
    input.boat.endsAt > input.boat.startsAt
      ? await findImportClashes(ctx.tx, [
          {
            boatId: facts.boatId,
            ...busyWindow(input.boat.startsAt, input.boat.endsAt, facts.turnaroundMinutes),
          },
        ])
      : [];
  if (imported.length > 0) {
    v.push({
      code: "IMPORTED_CLASH",
      message: `${facts.name} is booked on another calendar at that time.`,
      hard: false,
    });
  }
  assertNoHardViolations(v, input.acknowledgeWarnings ?? false);
  const dueGuard = await dueDateGuard(ctx, trip);

  // A new boat changes what the guest is paying for, priced or not: open
  // checkouts go first (a Quoted trip's checkout hold back to its quote hold).
  await cancelCheckouts(ctx, trip);
  const hold = await getTripHold(ctx.tx, trip.id);
  const { id: tripBoatId } = await insertTripBoat(ctx.tx, {
    tripId: trip.id,
    boatId: facts.boatId,
    ownerAccountId: facts.ownerAccountId,
    startsAt: input.boat.startsAt,
    endsAt: input.boat.endsAt,
    guestCount: input.boat.guestCount,
    pickupLocation: input.boat.pickupLocation?.trim() || null,
    sortOrder: locked.reduce((max, b) => Math.max(max, b.sortOrder + 1), 0),
  });
  if (trip.regionId === null && facts.regionId !== null) {
    await updateTrip(ctx.tx, trip.id, { regionId: facts.regionId });
  }
  // The boat is written: a balance now due after the trip starts undoes it all.
  await assertDueNotAfterTrip(ctx, dueGuard);
  await tripEvent(ctx, trip.id, {
    tripBoatId,
    boatId: facts.boatId,
    type: EVENT_TYPES.BOAT_ADDED,
    summary: `${facts.name} added`,
    after: {
      boatId: facts.boatId,
      startsAt: input.boat.startsAt,
      endsAt: input.boat.endsAt,
      guestCount: input.boat.guestCount,
    },
    data: { warnings: v.map((x) => x.code) },
  });
  await recordAcceptedImportClashes(ctx, trip.id, [
    { tripBoatId, boatName: facts.name, clashes: imported },
  ]);

  if (trip.stage === "RESERVED" || trip.stage === "CONFIRMED") {
    await holdTripDates(ctx, { tripId: trip.id, kind: "TRIP", expiresAt: null, imports: "skip" });
  } else if (
    trip.stage === "QUOTED" &&
    hold !== null &&
    (hold.expiresAt === null || hold.expiresAt > ctx.now)
  ) {
    await holdTripDates(ctx, {
      tripId: trip.id,
      kind:
        hold.kind === "CHECKOUT_HOLD" || hold.kind === "PAYMENT_CLEARING"
          ? hold.kind
          : "QUOTE_HOLD",
      expiresAt: hold.expiresAt,
      imports: "skip",
    });
  }

  const current = await getLines(ctx.tx, trip.id);
  const priced = current.some((l) => l.kind === "CHARTER");
  if (priced && charterFromRates(facts.rates, input.boat.startsAt, input.boat.endsAt) !== null) {
    // The new boat from its rates; boats staff haven't priced yet stay unpriced.
    const boats = boatsToRedraft(await loadPricingBoats(ctx, trip.id), current, [tripBoatId]);
    const offer = await tripOffer(ctx, trip);
    const keep = priceInputFromLines(
      current,
      new Map(boats.map((b) => [b.row.id, b.boatName])),
      trip.serviceFeeBps,
      offer
    );
    const result = priceBoats(
      boats,
      current,
      { boats: [], addOns: keep.addOns, offer },
      trip.serviceFeeBps
    );
    await writePricedLines(ctx, trip, result.lines, {
      was: current,
      data: { why: `${facts.name} added` },
      keepCheckouts: true,
    });
    await writePricedBoats(ctx, boats, result.boats, "boat added");
  }

  if (trip.stage === "CONFIRMED") {
    const { money } = await moneyNow(ctx, trip.id);
    await moveStage(ctx, trip, "RESERVED", {
      receivedCents: money.receivedCents,
      summary: "Back to Reserved: a boat was added (confirm it with its owner)",
    });
  }
  // Its owner is asked, or its OK recorded on its own (PORTALS 7.2.3).
  await askAfterChange(ctx, trip.id, [{ tripBoatId, changed: null, wasAsked: false }]);
  return { tripBoatId };
};
