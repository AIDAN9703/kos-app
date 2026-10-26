import { sendRefundToStripeFlow } from "@/features/payments/use-cases/refund-payment.flow";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import {
  cancelAndRefund,
  type CancelAndRefundInput,
  type CancelAndRefundResult,
} from "./cancel-and-refund";

/**
 * The Cancel and refund dialog (PORTALS 6.1 j): cancelAndRefund in one
 * transaction, then each card part to Stripe (sendRefundToStripeFlow), one
 * at a time. The trip is cancelled either way. A part Stripe refuses is
 * FAILED on the trip, with its reason, and the others still go; one Stripe
 * didn't answer stays pending for the daily reconcile. stripeCents is what
 * Stripe took; problems says what it didn't, in words staff can read.
 */
export async function cancelAndRefundFlow(
  input: CancelAndRefundInput,
  actor: StaffActor
): Promise<CancelAndRefundResult & { stripeCents: number; problems: string[] }> {
  const done = await runUseCase(cancelAndRefund, input, actor);
  const problems: string[] = [];
  let stripeCents = 0;
  for (const part of done.toStripe) {
    try {
      await sendRefundToStripeFlow(
        { refundId: part.refundId, paymentIntentId: part.paymentIntentId, notifyGuest: input.notifyGuest },
        actor
      );
      stripeCents += part.amountCents;
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }
  return { ...done, stripeCents, problems };
}
