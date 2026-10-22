import "server-only";

import { notImplemented } from "@/shared/lib/errors";

/** app/api/webhook/stripe → receiveStripeWebhookFlow. A 500 makes Stripe retry. */
export async function handleStripeWebhook(
  _body: string,
  _signature: string | null
): Promise<{ status: 200 | 400 | 500 }> {
  throw notImplemented("features/payments/stripe-webhook.data.ts#handleStripeWebhook");
}
