import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { findBusyConflicts } from "@/features/availability/queries/busy-time.reads";
import { findImportClashes } from "@/features/availability/queries/imported-events.reads";
import { moveTripBoatBusy } from "@/features/availability/use-cases/move-trip-boat-busy";
import { busyWindow } from "@/features/availability/domain/busy-window";
import type { OfferTerms } from "@/features/offers/offer.types";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { RULES } from "@/shared/domain/policy";
import { isMarketplace, type BookingSource, type RegionId } from "@/shared/domain/values";
import { requireActorCan } from "@/shared/lib/auth/actor";
import {
  assertNoHardViolations,
  RuleError,
  SlotTakenError,
  type RuleViolation,
} from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { checkBoatWindow } from "../domain/boat-rules";
import { NO_OWNER_ANSWER } from "../domain/confirmation";
import { draftLines, MARKETPLACE_REFUSED } from "../domain/pricing";
import { holdsDates } from "../domain/stages";
import { codeOnSource } from "../domain/trip-code";
import { getBoatRuleFacts } from "../queries/trip-boats.reads";
import { lockTripBoats, updateTripBoat } from "../queries/trip-boats.writes";
import { getLines } from "../queries/trip-lines.reads";
import { getTripTimezone } from "../queries/trips.reads";
import { lockTrip, updateTrip } from "../queries/trips.writes";
import { BOOKING_SOURCE_LABELS, formatBoatWhen } from "../trip-presentation";
import type { TripBoatRow, TripRow } from "../trip.types";
import { captainViolations, lockCaptains } from "./captain-checks";
import { assertDueNotAfterTrip, dueDateGuard } from "./due-date-guard";
import { retryReserve } from "./retry-reserve";
import {
  assertMayChangeTrip,
  assertOpenTrip,
  assertVisible,
  cancelCheckouts,
  emailData,
  moneyNow,
  moveStage,
  queueGuestMessage,
  recordAcceptedImportClashes,
  requireStaff,
  tripEvent,
  type AcceptedImportClashes,
} from "./trip-helpers";
import {
  boatsToRedraft,
  loadPricingBoats,
  offerWarnings,
  priceBoats,
  priceInputFromLines,
  rateCardFloor,
  tripOffer,
  writePricedBoats,
  writePricedLines,
} from "./trip-pricing";
import { captainAssignedKey } from "@/features/crew/domain/captain-sheet";
import { sendCaptainAssignedFlow } from "@/features/crew/use-cases/captain-notices.flow";
import { changedWords } from "../domain/owner-ask";
import { askAfterChange } from "./owner-answer-steps";
import { DEFAULT_TIMEZONE } from "@/shared/domain/local-time";

type BoatChange = {
  tripBoatId: string;
  startsAt?: Date;
  endsAt?: Date;
  guestCount?: number;
  pickupLocation?: string | null;
};

/** A text field as given: undefined keeps it, blank clears it. */
const text = (v: string | null | undefined) => (v === undefined ? undefined : v?.trim() || null);

/**
 * Times, guests and notes. A boat or time change on a CONFIRMED trip goes back to RESERVED (rule
 * 6.4).
 *
 * Needs trip:draft on a trip not booked yet, or trip:edit (assertMayChangeTrip).
 * Each changed boat's rules are checked again (5.4, staff
 * warnings). Its captain is checked again under their lock (5.5): a new time
 * in full (active, licensed through the new end, free), a new guest count
 * against their max passengers. An imported calendar clash warns (5.3); once
 * staff accept it, it is logged so the hourly check doesn't alert it again.
 * On a trip that holds its dates, a new time that's taken is refused before
 * anything is written, then the busy row moves with it (moveTripBoatBusy). A boat whose time moved needs its owner's OK again.
 * A broker's moved boat is priced from its rate for the new length (repriceMoved).
 * Moving into or out of a marketplace source changes the service fee
 * (marketplace trips carry none), so the lines are redrafted; only the team
 * (trip:discount) moves a trip into one. The trip's code stays through all of
 * it, worked out again on the charter: moving a trip that has one to a source
 * codes aren't for, or to a length under its minimum, is a warning. A paid
 * trip whose dates were taken may reserve once it moves to free ones. Without pay later (Operations, or a
 * broker on their own trip), a move that leaves the due-date override after
 * the new first day is refused, and nothing is saved (due-date-guard).
 */
export const updateTripDetails: UseCase<
  {
    tripId: string;
    boats?: BoatChange[];
    occasion?: string | null;
    guestNotes?: string | null;
    staffNotes?: string | null;
    source?: BookingSource;
    acknowledgeWarnings?: boolean;
  },
  { backToReserved: boolean }
> = async (ctx, input) => {
  requireStaff(ctx, { trip: ["draft"] });
  const trip: TripRow = await lockTrip(ctx.tx, input.tripId);
  assertMayChangeTrip(ctx, trip);
  if (input.source !== undefined && input.source !== trip.source && isMarketplace(input.source)) {
    requireActorCan(ctx.actor, { trip: ["discount"] }, MARKETPLACE_REFUSED);
  }
  const changes = input.boats ?? [];
  if (changes.length > 0 || input.source !== undefined) assertOpenTrip(trip);
  else assertVisible(trip);
  const locked = await lockTripBoats(ctx.tx, trip.id);

  type Planned = {
    change: BoatChange;
    boat: (typeof locked)[number];
    startsAt: Date;
    endsAt: Date;
    guestCount: number;
    moved: boolean;
  };
  const planned: Planned[] = [];
  for (const change of changes) {
    const boat = locked.find((b) => b.id === change.tripBoatId);
    if (!boat || boat.removedAt !== null) {
      throw new RuleError([
        { code: "NOT_ON_TRIP", message: "That boat isn't on this trip.", hard: true },
      ]);
    }
    const startsAt = change.startsAt ?? boat.startsAt;
    const endsAt = change.endsAt ?? boat.endsAt;
    const guestCount = change.guestCount ?? boat.guestCount;
    const moved =
      startsAt.getTime() !== boat.startsAt.getTime() || endsAt.getTime() !== boat.endsAt.getTime();
    planned.push({ change, boat, startsAt, endsAt, guestCount, moved });
  }

  const facts = await getBoatRuleFacts(
    ctx.tx,
    planned.map((p) => p.boat.boatId)
  );
  const v: RuleViolation[] = [];
  const holding = holdsDates(trip.stage);
  const timezone = (await getTripTimezone(ctx.tx, trip.id)) ?? DEFAULT_TIMEZONE;
  const accepted: AcceptedImportClashes[] = [];
  // The captains of the boats that change, under their locks (lock order 6, after the trip's).
  await lockCaptains(
    ctx,
    planned
      .filter((p) => p.moved || p.guestCount !== p.boat.guestCount)
      .map((p) => p.boat.captainUserId)
  );
  for (const p of planned) {
    const boatFacts = facts.get(p.boat.boatId)!;
    const guestsChanged = p.guestCount !== p.boat.guestCount;
    if (p.moved || guestsChanged) {
      v.push(
        ...checkBoatWindow({
          boat: boatFacts,
          tripRegionId: trip.regionId as RegionId | null,
          startsAt: p.startsAt,
          endsAt: p.endsAt,
          guestCount: p.guestCount,
          now: ctx.now,
          mode: "staff",
          instantBook: false,
        })
      );
      if (p.boat.captainUserId) {
        // A new time re-checks the captain in full (5.5); a new guest count, their max passengers.
        v.push(
          ...(await captainViolations(
            ctx,
            p.boat.captainUserId,
            {
              tripBoatId: p.boat.id,
              startsAt: p.startsAt,
              endsAt: p.endsAt,
              guestCount: p.guestCount,
            },
            { timezone, checks: p.moved ? "all" : "guests" }
          ))
        );
      }
    }
    if (!p.moved) continue;
    if (p.endsAt > p.startsAt) {
      const window = {
        boatId: p.boat.boatId,
        ...busyWindow(p.startsAt, p.endsAt, boatFacts.turnaroundMinutes),
      };
      if (holding) {
        const taken = await findBusyConflicts(
          ctx.tx,
          [window],
          locked.map((b) => b.id),
          ctx.now
        );
        if (taken.length > 0)
          throw new SlotTakenError(taken, `${boatFacts.name} is busy at the new time.`);
      }
      const imported = await findImportClashes(ctx.tx, [window]);
      if (imported.length > 0) {
        v.push({
          code: "IMPORTED_CLASH",
          message: `${boatFacts.name} is booked on another calendar at the new time.`,
          hard: false,
        });
        accepted.push({ tripBoatId: p.boat.id, boatName: boatFacts.name, clashes: imported });
      }
    }
  }
  const offer = await tripOffer(ctx, trip);
  if (offer && input.source !== undefined && input.source !== trip.source) {
    v.push(...codeOnSource(offer, input.source));
  }
  const acknowledged = input.acknowledgeWarnings ?? false;
  // With a code, the new length's price below may add a warning: they're all asked there at once.
  const asksLater = offer !== null && rateCardFloor(ctx) && planned.some((p) => p.moved);
  assertNoHardViolations(v, acknowledged || asksLater);
  const dueGuard = planned.some((p) => p.moved) ? await dueDateGuard(ctx, trip) : null;

  let anyMoved = false;
  for (const p of planned) {
    const pickup = text(p.change.pickupLocation);
    const otherChanges =
      p.guestCount !== p.boat.guestCount ||
      (pickup !== undefined && pickup !== p.boat.pickupLocation);
    if (!p.moved && !otherChanges) continue;
    await updateTripBoat(ctx.tx, p.boat.id, {
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      guestCount: p.guestCount,
      ...(pickup !== undefined ? { pickupLocation: pickup } : {}),
      // The owner agreed to the old time (rule 6.4: reconfirm).
      ...(p.moved ? NO_OWNER_ANSWER : {}),
    });
    if (p.moved) {
      anyMoved = true;
      // It clears the boat's lapsed holds first, then rewrites the row (a 23P01 is SlotTakenError).
      await moveTripBoatBusy(ctx, { tripBoatId: p.boat.id });
      await tripEvent(ctx, trip.id, {
        tripBoatId: p.boat.id,
        type: EVENT_TYPES.RESCHEDULED,
        summary: `${facts.get(p.boat.boatId)!.name} moved`,
        before: { startsAt: p.boat.startsAt, endsAt: p.boat.endsAt },
        after: { startsAt: p.startsAt, endsAt: p.endsAt },
        data: { warnings: v.map((x) => x.code) },
      });
    }
    if (otherChanges) {
      await tripEvent(ctx, trip.id, {
        tripBoatId: p.boat.id,
        type: EVENT_TYPES.DETAILS_CHANGED,
        summary: `${facts.get(p.boat.boatId)!.name}: details changed`,
        before: { guestCount: p.boat.guestCount, pickupLocation: p.boat.pickupLocation },
        after: { guestCount: p.guestCount, pickupLocation: pickup ?? p.boat.pickupLocation },
      });
    }
  }

  // The boats are written: a balance now due after the trip starts undoes it all.
  if (anyMoved) await assertDueNotAfterTrip(ctx, dueGuard);
  await recordAcceptedImportClashes(ctx, trip.id, accepted);

  const tripPatch: Parameters<typeof updateTrip>[2] = {};
  const occasion = text(input.occasion);
  const guestNotes = text(input.guestNotes);
  const staffNotes = text(input.staffNotes);
  if (occasion !== undefined && occasion !== trip.occasion) tripPatch.occasion = occasion;
  if (guestNotes !== undefined && guestNotes !== trip.guestNotes) tripPatch.guestNotes = guestNotes;
  if (staffNotes !== undefined && staffNotes !== trip.staffNotes) tripPatch.staffNotes = staffNotes;
  const sourceChanged = input.source !== undefined && input.source !== trip.source;
  let feeChanged = false;
  if (sourceChanged) {
    tripPatch.source = input.source;
    if (isMarketplace(input.source!) !== isMarketplace(trip.source)) {
      tripPatch.serviceFeeBps = isMarketplace(input.source!)
        ? RULES.marketplaceServiceFeeBps
        : (await getPolicy(ctx.tx)).serviceFeeBps;
      feeChanged = tripPatch.serviceFeeBps !== trip.serviceFeeBps;
    }
  }
  if (Object.keys(tripPatch).length > 0) {
    await updateTrip(ctx.tx, trip.id, tripPatch);
    const before = Object.fromEntries(
      Object.keys(tripPatch).map((k) => [k, trip[k as keyof typeof tripPatch]])
    );
    await tripEvent(ctx, trip.id, {
      type: EVENT_TYPES.DETAILS_CHANGED,
      summary: sourceChanged
        ? `Source: ${BOOKING_SOURCE_LABELS[trip.source]} → ${BOOKING_SOURCE_LABELS[input.source!]}`
        : "Trip details changed",
      before,
      after: tripPatch,
    });
  }
  if (feeChanged) {
    const boats = await loadPricingBoats(ctx, trip.id);
    const lines = await getLines(ctx.tx, trip.id);
    if (lines.some((l) => l.kind !== "REFUND_CREDIT")) {
      const redraft = priceInputFromLines(
        lines,
        new Map(boats.map((b) => [b.row.id, b.boatName])),
        tripPatch.serviceFeeBps!,
        offer
      );
      await writePricedLines(ctx, trip, draftLines(redraft), {
        was: lines,
        data: { why: "service fee changed with the source" },
      });
    }
  }

  let backToReserved = false;
  if (anyMoved) {
    if (rateCardFloor(ctx)) {
      const late = await repriceMoved(
        ctx,
        trip,
        planned.filter((p) => p.moved).map((p) => p.boat.id),
        tripPatch.serviceFeeBps ?? trip.serviceFeeBps,
        offer
      );
      assertNoHardViolations([...v, ...late], acknowledged);
    }
    if (trip.stage === "CONFIRMED") {
      const { money } = await moneyNow(ctx, trip.id);
      await moveStage(ctx, trip, "RESERVED", {
        receivedCents: money.receivedCents,
        summary: "Back to Reserved: a boat or time changed (reconfirm with the owner)",
      });
      backToReserved = true;
    }
    // The checkout's description and the due date can both move with the dates.
    await cancelCheckouts(ctx, trip);
    await retryReserve(ctx, trip.id);
    await tellAboutNewTimes(
      ctx,
      trip,
      planned.filter((p) => p.moved),
      timezone
    );
  }
  return { backToReserved };
};

/**
 * Rule 13 for a broker: each moved boat that has a price is priced again from
 * its rate for the new length, in the same transaction, so a longer trip
 * never keeps a shorter one's charter. A boat with no rate for the new length
 * can't move: only the team prices it (noPrice). The page opens the price
 * for a boat priced by hand, so the broker can price it higher again. Returns
 * the warnings the new price gives the trip's code (offerWarnings).
 */
async function repriceMoved(
  ctx: Ctx,
  trip: TripRow,
  tripBoatIds: string[],
  serviceFeeBps: number,
  offer: OfferTerms | null
): Promise<RuleViolation[]> {
  const current = await getLines(ctx.tx, trip.id);
  const boats = boatsToRedraft(await loadPricingBoats(ctx, trip.id), current);
  const moved = boats.filter((b) => tripBoatIds.includes(b.row.id));
  if (moved.length === 0) return [];
  const keep = priceInputFromLines(
    current,
    new Map(boats.map((b) => [b.row.id, b.boatName])),
    serviceFeeBps,
    offer
  );
  const result = priceBoats(
    boats,
    current,
    {
      boats: moved.map((b) => ({ tripBoatId: b.row.id, useRate: true })),
      addOns: keep.addOns,
      offer,
    },
    serviceFeeBps,
    { rateCardFloor: true }
  );
  await writePricedLines(ctx, trip, result.lines, {
    was: current,
    data: { why: "new length, from the rate" },
  });
  await writePricedBoats(ctx, boats, result.boats, "trip moved");
  return offerWarnings(offer, current, result.lines);
}

/**
 * A new time (PORTALS 7.2.3, 10.1 row 16): each moved boat's owner is asked
 * again with what changed (askAfterChange), its captain gets the trip sheet
 * and invite again, and a booked trip's guest hears the new time.
 */
async function tellAboutNewTimes(
  ctx: Ctx,
  trip: TripRow,
  moved: { boat: TripBoatRow; startsAt: Date; endsAt: Date }[],
  timezone: string
): Promise<void> {
  await askAfterChange(
    ctx,
    trip.id,
    moved.map((p) => ({
      tripBoatId: p.boat.id,
      changed: changedWords(p.boat, p, timezone),
      wasAsked: p.boat.ownerAskedAt !== null,
    }))
  );
  for (const p of moved) {
    const captainUserId = p.boat.captainUserId;
    if (!captainUserId) continue;
    const notice = {
      tripBoatId: p.boat.id,
      captainUserId,
      dedupeKey: captainAssignedKey(p.boat.id, captainUserId, ctx.now),
      issuedAt: ctx.now.toISOString(),
    };
    ctx.after(() => sendCaptainAssignedFlow(notice));
  }
  if (trip.stage !== "RESERVED" && trip.stage !== "CONFIRMED") return;
  const was = moved
    .map((p) => formatBoatWhen(p.boat.startsAt, p.boat.endsAt, timezone, { zone: true }))
    .join("; ");
  const data = await emailData(ctx, trip.id);
  queueGuestMessage(ctx, {
    template: "guest.trip_rescheduled",
    data: { trip: data, was },
    dedupeKey: `trip_rescheduled:${trip.id}:${ctx.now.toISOString()}`,
    trip: data,
    customerId: trip.customerId,
    sms: true,
  });
}
