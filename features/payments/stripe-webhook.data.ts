import "server-only";

import { z } from "zod";
import { receiveStripeWebhookFlow } from "./use-cases";

/**
 * The Stripe-Signature header ("t=…,v1=…"). Without one the request isn't
 * from Stripe, and nothing in the body is read.
 */
const signatureSchema = z.string().min(1).max(4_000);

/**
 * app/api/webhook/stripe (ARCHITECTURE 4.9). Stripe proves itself with its
 * signature: receiveStripeWebhookFlow checks it against every configured
 * secret and checks livemode against this deployment, then claims the event
 * in stripe_event and runs its handler.
 * - 200: handled, already handled, or the other mode's event (logged and ignored).
 * - 400: no signature or a bad one. Stripe gives up on it.
 * - 500: the handler failed. Stripe retries for up to 3 days, and the
 *   stripe_event claim keeps a retry from doing the work twice.
 */
export async function handleStripeWebhook(
  body: string,
  signature: string | null
): Promise<{ status: 200 | 400 | 500 }> {
  const header = signatureSchema.safeParse(signature);
  if (!header.success) return { status: 400 };
  return receiveStripeWebhookFlow(body, header.data);
}
