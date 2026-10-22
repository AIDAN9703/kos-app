import Stripe from "stripe";
import type { RefundStatus } from "@/shared/domain/values";
import { getStripe } from "@/shared/lib/services/stripe.service";
import { mapRefundStatus } from "../payment.types";

/**
 * Stripe said no for good (an invalid request, a card or permission error):
 * the refund will never happen. Anything else (the network, Stripe being
 * down) may still have made it, so it is thrown and the refund stays PENDING
 * for the daily reconcile to retry with the same key.
 */
function isRefusal(error: unknown): error is Stripe.errors.StripeError {
  return (
    error instanceof Stripe.errors.StripeInvalidRequestError ||
    error instanceof Stripe.errors.StripeCardError ||
    error instanceof Stripe.errors.StripePermissionError
  );
}

/**
 * refunds.create with metadata { refund_id, trip_id } and idempotency key
 * refund-<refundId> (4.6). A refusal comes back as { failure }.
 */
export async function createStripeRefund(r: {
  refundId: string;
  tripId: string;
  paymentIntentId: string;
  amountCents: number;
}): Promise<{ id: string; status: RefundStatus } | { failure: string }> {
  try {
    const refund = await getStripe().refunds.create(
      {
        payment_intent: r.paymentIntentId,
        amount: r.amountCents,
        metadata: { refund_id: r.refundId, trip_id: r.tripId },
      },
      { idempotencyKey: `refund-${r.refundId}` }
    );
    return { id: refund.id, status: mapRefundStatus(refund.status) };
  } catch (error) {
    if (isRefusal(error)) return { failure: error.message };
    throw error;
  }
}

/** Every refund Stripe has for the intent, oldest first. */
export async function listStripeRefunds(paymentIntentId: string): Promise<Stripe.Refund[]> {
  const refunds = await getStripe()
    .refunds.list({ payment_intent: paymentIntentId, limit: 100 })
    .autoPagingToArray({ limit: 1000 });
  return refunds.sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
}
