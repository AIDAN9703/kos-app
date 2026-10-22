import { markStripeEventIgnored } from "@/features/payments/queries/stripe-events.writes";
import { verifyWebhookSignature } from "@/features/payments/stripe/webhook";
import config from "@/shared/lib/config";
import { inTransaction } from "@/shared/lib/use-case";
import { handleStripeEventFlow } from "./handle-stripe-event.flow";

/**
 * Verifies the signature and livemode, then handleStripeEventFlow.
 * - A bad signature is 400: Stripe stops, and nothing is read from the body.
 * - The other mode's event (live and test endpoints can share the URL) is
 *   logged as ignored and acknowledged: a test payment never touches real
 *   trips, and a live one never reaches a preview build.
 * - A handler failure is 500, so Stripe retries.
 */
export async function receiveStripeWebhookFlow(
  body: string,
  signature: string
): Promise<{ status: 200 | 400 | 500 }> {
  const event = verifyWebhookSignature(body, signature);
  if (!event) return { status: 400 };

  if (event.livemode !== config.stripeLive) {
    const reason = `Ignored: ${event.livemode ? "live" : "test"}-mode event on a ${config.stripeLive ? "live" : "test"} deployment`;
    console.warn(`[Webhook] ${event.type} ${event.id}: ${reason}`);
    try {
      await inTransaction((tx) => markStripeEventIgnored(tx, event, reason));
    } catch (error) {
      console.error(`[Webhook] Logging ignored event ${event.id} failed:`, error);
    }
    return { status: 200 };
  }

  try {
    await handleStripeEventFlow(event);
    return { status: 200 };
  } catch (error) {
    console.error(`[Webhook] ${event.type} ${event.id} failed:`, error);
    return { status: 500 };
  }
}
