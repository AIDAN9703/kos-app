import { listStripeRefunds } from "@/features/payments/stripe/refunds";
import { STRIPE_ACTOR } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { applyRefundList } from "./apply-refund-list";

/**
 * On charge.refunded and refund.*: lists Stripe's refunds outside the transaction, then
 * applyRefundList. Stripe's list is the truth; an older list read by a
 * slower call can't undo a newer one, since statuses only move forward.
 * A full refund on a trip still on is alerted from inside applyRefundList.
 * Throws, so a webhook delivery is retried.
 */
export async function syncRefundsFlow(paymentIntentId: string): Promise<void> {
  const refunds = await listStripeRefunds(paymentIntentId);
  await runUseCase(applyRefundList, { paymentIntentId, refunds }, STRIPE_ACTOR);
}
