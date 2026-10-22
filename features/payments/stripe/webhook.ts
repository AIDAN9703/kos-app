import type Stripe from "stripe";
import config from "@/shared/lib/config";
import { getStripe } from "@/shared/lib/services/stripe.service";

/**
 * The verified event, checked against every configured webhook secret, or
 * null. Both modes' secrets are accepted because Stripe's test and live
 * endpoints can point at the same URL: a genuine event from the other mode
 * is then acknowledged and ignored (receiveStripeWebhookFlow) rather than
 * rejected and retried for days. The Connect secrets belong to the second
 * endpoint at the same URL, for events on owners' connected accounts.
 */
export function verifyWebhookSignature(body: string, signature: string): Stripe.Event | null {
  const secrets = [
    config.stripeWebhookSecret,
    process.env.STRIPE_WEBHOOK_SECRET,
    process.env.STRIPE_LIVE_WEBHOOK_SECRET,
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET,
    process.env.STRIPE_LIVE_CONNECT_WEBHOOK_SECRET,
  ].filter((s, i, all): s is string => Boolean(s) && all.indexOf(s) === i);

  for (const secret of secrets) {
    try {
      return getStripe().webhooks.constructEvent(body, signature, secret);
    } catch {
      // Try the next secret.
    }
  }
  console.error("[Webhook] Signature verification failed");
  return null;
}
