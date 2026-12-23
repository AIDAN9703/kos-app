import { releaseTripDates } from "@/features/availability/use-cases/release-trip-dates";
import { offerCents } from "@/features/offers/domain/offer-rules";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { tripTotalCents } from "@/shared/money";
import { charterCentsOf, draftLines } from "../domain/pricing";
import { getTripBoats } from "../queries/trip-boats.reads";
import { updateTripBoat } from "../queries/trip-boats.writes";
import { getLines } from "../queries/trip-lines.reads";
import { deleteLinesForTripBoat } from "../queries/trip-lines.writes";
import {
  actorUserId,
  assertMayChangeTrip,
  assertOnTrip,
  assertOpenTrip,
  cancelCheckouts,
  confirmIfReady,
  lockTripOfBoat,
  requireStaff,
  tripEvent,
} from "./trip-helpers";
import { lineSummary, priceInputFromLines, tripOffer, writePricedLines } from "./trip-pricing";
import { getOwnerAskFact } from "../queries/owner-asks.reads";
import { tellCaptainOff, tellOwnerOff } from "./owner-answer-steps";

/**
 * Rule 7.5: the boat's lines go, and its owner pay waits on a decision.
 *
 * Needs trip:draft on a trip not booked yet, or trip:edit (assertMayChangeTrip),
 * on an open trip, and the trip keeps at least one boat (to close it, mark it
 * lost or cancel it). The boat's dates are released and the service fee is
 * rebuilt on what's left, and so is the code, from its own terms (under its
 * minimum it still comes off, and the trip page says so); a hand discount
 * larger than what's left after the code is cut to it, and one whose share of
 * what's left grows needs an admin (rule 13).
 * Any refund is staff's call (9.1). The owner pay stays as it was, and its
 * payout waits (DROPPED_AWAITING_DECISION) until staff set it again (9.3).
 * If the boat was the last one unconfirmed, the trip is Confirmed.
 */
export const dropTripBoat: UseCase<{ tripBoatId: string; reason: string }, void> = async (
  ctx,
  input
) => {
  requireStaff(ctx, { trip: ["draft"] });
  const reason = input.reason.trim();
  if (!reason) {
    throw new RuleError([
      { code: "DROP_REASON", message: "Say why the boat is dropped.", hard: true },
    ]);
  }
  const { trip, boats: locked, boat } = await lockTripOfBoat(ctx, input.tripBoatId);
  assertMayChangeTrip(ctx, trip);
  assertOpenTrip(trip);
  assertOnTrip(trip, boat);
  if (!locked.some((b) => b.removedAt === null && b.id !== boat.id)) {
    throw new RuleError([
      {
        code: "LAST_BOAT",
        message: "A trip needs a boat: mark it lost or cancel it instead.",
        hard: true,
      },
    ]);
  }
  const name =
    (await getTripBoats(ctx.tx, trip.id)).find((b) => b.id === boat.id)?.boatName ?? "The boat";
  const was = await getLines(ctx.tx, trip.id);
  const totalBeforeCents = tripTotalCents(was);

  // Read before it's dropped: the owner and the captain are told it's off (10.1 row 17).
  const askFacts = await getOwnerAskFact(ctx.tx, boat.id);
  await tellCaptainOff(ctx, boat.id, "TAKEN_OFF");
  const removed = await deleteLinesForTripBoat(ctx.tx, boat.id);
  await updateTripBoat(ctx.tx, boat.id, {
    removedAt: ctx.now,
    removedByUserId: actorUserId(ctx),
    removedReason: reason,
  });
  await releaseTripDates(ctx, { tripId: trip.id, tripBoatIds: [boat.id] });

  const left = await getLines(ctx.tx, trip.id);
  const remaining = await getTripBoats(ctx.tx, trip.id);
  const offer = await tripOffer(ctx, trip);
  const redraft = priceInputFromLines(
    left,
    new Map(remaining.map((b) => [b.id, b.boatName])),
    trip.serviceFeeBps,
    offer
  );
  const base = tripTotalCents(
    left.filter(
      (l) =>
        l.kind === "CHARTER" || l.kind === "CLEANING" || l.kind === "ADD_ON" || l.kind === "OTHER"
    )
  );
  const afterCode = Math.max(0, base - (offer ? offerCents(offer, charterCentsOf(left)) : 0));
  const discountCut = redraft.discountCents > afterCode;
  const written = await writePricedLines(
    ctx,
    trip,
    draftLines({ ...redraft, discountCents: Math.min(redraft.discountCents, afterCode) }),
    // The discount rule compares with the lines before the drop: a smaller base can't stretch it.
    { was, data: { why: `${name} dropped`, discountCut }, keepCheckouts: true }
  );
  // Open checkouts were for the total before the boat's lines went.
  if (written.totalAfterCents !== totalBeforeCents) await cancelCheckouts(ctx, trip);
  await tripEvent(ctx, trip.id, {
    tripBoatId: boat.id,
    boatId: boat.boatId,
    type: EVENT_TYPES.BOAT_DROPPED,
    summary: `${name} dropped: ${reason}`,
    content: reason,
    before: { totalCents: totalBeforeCents, lines: removed.map(lineSummary) },
    after: { totalCents: written.totalAfterCents, ownerPayCents: boat.ownerPayCents },
    data: { discountCut },
  });
  if (askFacts) {
    await tellOwnerOff(ctx, askFacts, {
      dropped: true,
      booked: trip.stage === "RESERVED" || trip.stage === "CONFIRMED",
    });
  }
  await confirmIfReady(ctx, trip.id);
};
