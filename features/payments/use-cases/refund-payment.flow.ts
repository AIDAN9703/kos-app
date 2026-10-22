import { db } from "@/database/client";
import { getPayment, getRefund } from "@/features/payments/queries/payments.reads";
import { createStripeRefund } from "@/features/payments/stripe/refunds";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { ConflictError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { sendRefundIssuedFlow } from "./payment-messages.flow";
import { prepareRefund } from "./prepare-refund";
import { recordRefundResult } from "./record-refund-result";

/**
 * Needs payment:refund. prepareRefund, Stripe, then recordRefundResult (4.6).
 *
 * If Stripe doesn't answer, the refund stays PENDING and the daily reconcile
 * retries it with the same idempotency key; staff are told. If Stripe
 * refuses, the refund is FAILED (its credit line gone) and staff see why.
 */
export async function refundPaymentFlow(
  i: Parameters<typeof prepareRefund>[1],
  actor: StaffActor
): Promise<{ refundId: string }> {
  const prep = await runUseCase(prepareRefund, i, actor);
  if (!prep.stripe) return { refundId: prep.refundId };

  const refund = await getRefund(db, prep.refundId);
  const payment = refund ? await getPayment(db, refund.paymentId) : null;
  if (!refund || !payment) throw new Error(`refundPaymentFlow: refund ${prep.refundId} is gone`);

  let result: Awaited<ReturnType<typeof createStripeRefund>>;
  try {
    result = await createStripeRefund({
      refundId: refund.id,
      tripId: payment.tripId,
      paymentIntentId: prep.stripe.paymentIntentId,
      amountCents: refund.amountCents,
    });
  } catch (error) {
    console.error(`[Refunds] Stripe didn't answer for refund ${refund.id}:`, error);
    throw new ConflictError(
      "Stripe didn't answer. The refund is saved as pending and will be retried automatically."
    );
  }
  await runUseCase(recordRefundResult, { refundId: refund.id, result }, actor);
  if ("failure" in result) {
    throw new ConflictError(`Stripe didn't make the refund: ${result.failure}`);
  }
  // Stripe can also answer with a refund that already failed or was cancelled.
  if (result.status === "FAILED" || result.status === "CANCELLED") {
    throw new ConflictError(
      `Stripe didn't make the refund: it reports it ${result.status.toLowerCase()}.`
    );
  }
  if (i.notifyGuest) await sendRefundIssuedFlow({ refundId: refund.id });
  return { refundId: refund.id };
}
