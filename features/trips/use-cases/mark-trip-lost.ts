import { releaseTripDates } from "@/features/availability/use-cases/release-trip-dates";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { LostReason } from "@/shared/domain/values";
import { RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { lockTripBoats } from "../queries/trip-boats.writes";
import { lockTrip, updateTrip } from "../queries/trips.writes";
import { LOST_REASON_LABELS } from "../trip-presentation";
import {
  actorUserId,
  assertVisible,
  cancelCheckouts,
  moneyNow,
  moveStage,
  requireStaffOrSystem,
  tripEvent,
  tripRef,
} from "./trip-helpers";
import { getTripOwnerAskFacts } from "../queries/owner-asks.reads";
import { tellOwnerOff } from "./owner-answer-steps";

/**
 * Closes a trip that received nothing: its dates are released and open checkouts expire.
 * Pay later, if it was set, is cleared (it was a decision to reserve this trip).
 *
 * Needs trip:mark-lost (brokers may), or the lose-expired job. A trip that
 * received money is cancelled instead (the stage rules refuse it), and one
 * with a bank payment still clearing waits until it clears or fails.
 */
export const markTripLost: UseCase<
  { tripId: string; reason: LostReason; note?: string | null },
  void
> = async (ctx, input) => {
  requireStaffOrSystem(ctx, { trip: ["mark-lost"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  await lockTripBoats(ctx.tx, trip.id);
  const { money } = await moneyNow(ctx, trip.id);
  if (money.clearingCents > 0) {
    throw new RuleError([
      {
        code: "PAYMENT_CLEARING",
        message: `A bank payment on ${tripRef(trip)} is still clearing: wait until it clears or fails.`,
        hard: true,
      },
    ]);
  }
  const note = input.note?.trim() || null;
  // Owners asked or told about it hear it's off (10.1 row 17); read before the move.
  const owners = await getTripOwnerAskFacts(ctx.tx, trip.id);
  await cancelCheckouts(ctx, trip);
  await moveStage(ctx, trip, "LOST", {
    receivedCents: money.receivedCents,
    patch: {
      lostReason: input.reason,
      cancelReason: null,
      closedAt: ctx.now,
      closedByUserId: actorUserId(ctx),
      closeNote: note,
    },
    summary: `Lost: ${LOST_REASON_LABELS[input.reason]}`,
    content: note,
    data: { reason: input.reason },
  });
  await releaseTripDates(ctx, { tripId: trip.id });
  for (const f of owners) await tellOwnerOff(ctx, f, { dropped: false, booked: false });
  // Pay later was a decision to reserve this trip; it ends with it, so a
  // reopened trip doesn't reserve again without staff deciding again.
  if (trip.payLaterSetAt !== null) {
    await updateTrip(ctx.tx, trip.id, {
      payLaterReason: null,
      payLaterSetAt: null,
      payLaterSetByUserId: null,
    });
    await tripEvent(ctx, trip.id, {
      type: EVENT_TYPES.PAY_LATER_SET,
      summary: "Pay later cleared: the trip was lost",
      before: { payLaterReason: trip.payLaterReason },
      after: { payLaterReason: null },
    });
  }
};
