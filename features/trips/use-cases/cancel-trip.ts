import { releaseTripDates } from "@/features/availability/use-cases/release-trip-dates";
import type { CancelReason } from "@/shared/domain/values";
import type { UseCase } from "@/shared/lib/use-case";
import { formatCents } from "@/shared/money";
import { lockTripBoats } from "../queries/trip-boats.writes";
import { lockTrip } from "../queries/trips.writes";
import { CANCEL_REASON_LABELS } from "../trip-presentation";
import {
  actorUserId,
  assertVisible,
  cancelCheckouts,
  emailData,
  moneyNow,
  moveStage,
  queueGuestMessage,
  requireStaff,
} from "./trip-helpers";

/**
 * Closes a trip that received money. Needs trip:cancel-paid.
 *
 * The dates are released and any open payment link stops working (rule 9.2).
 * Refunds are separate, decided by staff (9.1), and each boat's owner pay
 * waits on a decision (9.3: the payout hold CANCELLED_AWAITING_DECISION).
 * With notifyGuest the guest gets guest.trip_cancelled after commit.
 */
export const cancelTrip: UseCase<
  {
    tripId: string;
    reason: CancelReason;
    note?: string | null;
    notifyGuest: boolean;
    /** Said after the summary (Cancel and refund: what's still to send back by hand). */
    alsoSay?: string | null;
  },
  void
> = async (ctx, input) => {
  requireStaff(ctx, { trip: ["cancel-paid"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  await lockTripBoats(ctx.tx, trip.id);
  const { money } = await moneyNow(ctx, trip.id);
  const note = input.note?.trim() || null;
  await cancelCheckouts(ctx, trip);
  await moveStage(ctx, trip, "CANCELLED", {
    receivedCents: money.receivedCents,
    patch: {
      cancelReason: input.reason,
      lostReason: null,
      closedAt: ctx.now,
      closedByUserId: actorUserId(ctx),
      closeNote: note,
    },
    summary:
      `Cancelled: ${CANCEL_REASON_LABELS[input.reason]} (${formatCents(money.paidCents)} paid)` +
      (input.alsoSay ? ` · ${input.alsoSay}` : ""),
    content: note,
    data: { reason: input.reason, paidCents: money.paidCents, notifyGuest: input.notifyGuest },
  });
  await releaseTripDates(ctx, { tripId: trip.id });
  if (input.notifyGuest) {
    const data = await emailData(ctx, trip.id);
    queueGuestMessage(ctx, {
      template: "guest.trip_cancelled",
      data: { trip: data, reason: input.reason },
      dedupeKey: `trip_cancelled:${trip.id}`,
      trip: data,
      customerId: trip.customerId,
    });
  }
};
