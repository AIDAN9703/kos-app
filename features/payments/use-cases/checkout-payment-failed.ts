import { getTripHold } from "@/features/availability/queries/busy-time.reads";
import { releaseTripDates } from "@/features/availability/use-cases/release-trip-dates";
import { logEvent } from "@/features/history/log";
import { alertTeam } from "@/features/messaging/alerts";
import {
  getPaymentBySession,
  getPaymentTripContext,
} from "@/features/payments/queries/payments.reads";
import { closePayment, lockPayment } from "@/features/payments/queries/payments.writes";
import type { PaymentRow } from "@/features/payments/payment.types";
import { lockTrip, updateTrip } from "@/features/trips/queries/trips.writes";
import { moneyNow } from "@/features/trips/use-cases/trip-helpers";
import type { TripRow } from "@/features/trips/trip.types";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { formatCents } from "@/shared/money";
import { adminTripUrl } from "@/features/trips/domain/trip-links";
import { sendPaymentFailedFlow } from "./payment-messages.flow";

/**
 * async_payment_failed (4.3): the payment becomes FAILED, a QUOTED trip's
 * PAYMENT_CLEARING row is released, and the team and guest are told.
 */
export const checkoutPaymentFailed: UseCase<{ sessionId: string }, void> = async (ctx, input) => {
  const found = await getPaymentBySession(ctx.tx, input.sessionId);
  if (!found) {
    console.warn(`[Checkout] Failed payment for session ${input.sessionId}, which we don't know`);
    return;
  }
  const trip = await lockTrip(ctx.tx, found.tripId);
  const payment = await lockPayment(ctx.tx, found.id);
  await markCheckoutFailed(ctx, trip, payment);
};

/**
 * The failure itself, shared with recordCheckoutPayment (a fulfill that finds
 * the debit bounced). The caller holds the trip and payment locks. True when
 * this call made the payment FAILED.
 *
 * A hidden Instant Book trip whose debit failed becomes an ordinary Quoted
 * trip rather than being deleted: the guest is told to pay again from it,
 * and its hold lapses as usual if they don't.
 */
export async function markCheckoutFailed(
  ctx: Ctx,
  trip: TripRow,
  payment: PaymentRow
): Promise<boolean> {
  const { changed } = await closePayment(ctx.tx, payment.id, "FAILED");
  if (!changed) return false;

  if (trip.stage === "QUOTED") {
    const hold = await getTripHold(ctx.tx, trip.id);
    if (hold?.kind === "PAYMENT_CLEARING") await releaseTripDates(ctx, { tripId: trip.id });
  }
  if (trip.hiddenUntilPaid) await updateTrip(ctx.tx, trip.id, { hiddenUntilPaid: false });

  const context = await getPaymentTripContext(ctx.tx, trip.id);
  await logEvent(ctx, {
    tripId: trip.id,
    customerId: context?.customer.id,
    type: EVENT_TYPES.PAYMENT_FAILED,
    summary: `Bank payment of ${formatCents(payment.amountCents)} failed`,
    before: { state: payment.state },
    after: { state: "FAILED" },
    data: { paymentId: payment.id, paymentIntentId: payment.stripePaymentIntentId },
  });

  // KOS-1054: the same money may have been taken another way while this one cleared.
  // With nothing left to pay, guest.payment_failed doesn't ask again, and the team is told so.
  const { money } = await moneyNow(ctx, trip.id);
  const guestNext =
    money.balanceCents === 0
      ? "Nothing is left to pay on this trip, so the guest wasn't asked to pay again."
      : "The guest was asked to pay again from their trip page.";

  ctx.after(() =>
    alertTeam({
      kind: "payment_failed",
      subject: `Payment failed: ${context?.tripRef ?? "a trip"} · ${context?.customer.name ?? "a guest"}`,
      heading: "A bank payment didn't go through",
      lines: [
        { label: "Trip", value: context?.tripRef ?? null },
        { label: "Guest", value: context?.customer.name ?? null },
      ],
      note:
        trip.stage === "QUOTED"
          ? `The trip isn't reserved by this payment, and its dates are free again. ${guestNext}`
          : guestNext,
      figures: "trip",
      link: adminTripUrl(trip.id),
      tripId: trip.id,
      dedupeKey: `team:payment_failed:${payment.id}`,
    })
  );
  ctx.after(() => sendPaymentFailedFlow({ paymentId: payment.id }));
  return true;
}
