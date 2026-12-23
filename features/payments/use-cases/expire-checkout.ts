import { revertCheckoutHold } from "@/features/availability/use-cases/revert-checkout-hold";
import {
  getPayment,
  getPaymentBySession,
  listOtherPendingCheckouts,
} from "@/features/payments/queries/payments.reads";
import { closePayment, lockPayment } from "@/features/payments/queries/payments.writes";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { deleteAbandonedInstantBook } from "@/features/trips/use-cases/delete-abandoned-instant-book";
import { RULES } from "@/shared/domain/policy";
import type { UseCase } from "@/shared/lib/use-case";

/**
 * The PENDING payment becomes CANCELLED. An abandoned hidden Instant Book trip
 * is deleted; otherwise the checkout hold is reverted (4.3).
 *
 * Both only when no other checkout on the trip is still open: a guest who
 * started again holds the dates through the newer one. A payment that was
 * paid in the meantime is left as it is, and so is the trip when Stripe says a
 * session ended (sessionId) that we closed ourselves: whatever cancelled its
 * payment saw to the trip, which the guest may be about to pay at a new price.
 */
export const expireCheckout: UseCase<
  { sessionId: string } | { paymentId: string },
  { tripDeleted: boolean }
> = async (ctx, input) => {
  const found =
    "sessionId" in input
      ? await getPaymentBySession(ctx.tx, input.sessionId)
      : await getPayment(ctx.tx, input.paymentId);
  if (!found) return { tripDeleted: false };
  const trip = await lockTrip(ctx.tx, found.tripId);
  const payment = await lockPayment(ctx.tx, found.id);
  if (payment.state !== "PENDING" && payment.state !== "CANCELLED") return { tripDeleted: false };
  if ("sessionId" in input && payment.state === "CANCELLED") return { tripDeleted: false };
  await closePayment(ctx.tx, payment.id, "CANCELLED");

  // A row whose session isn't attached yet counts as open for the hold's 30 minutes.
  const stillOpen = (await listOtherPendingCheckouts(ctx.tx, trip.id, payment.id)).some(
    (p) =>
      (p.checkoutExpiresAt?.getTime() ??
        p.createdAt.getTime() + RULES.checkoutHoldMinutes * 60_000) > ctx.now.getTime()
  );
  if (stillOpen) return { tripDeleted: false };

  if (trip.hiddenUntilPaid) {
    const { deleted } = await deleteAbandonedInstantBook(ctx, { tripId: trip.id });
    if (deleted) return { tripDeleted: true };
  }
  if (trip.stage === "QUOTED") await revertCheckoutHold(ctx, { tripId: trip.id });
  return { tripDeleted: false };
};
