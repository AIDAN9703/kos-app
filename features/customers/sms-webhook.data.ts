import "server-only";

import { notImplemented } from "@/shared/lib/errors";

/**
 * app/api/webhook/twilio: checks X-Twilio-Signature (an HMAC with
 * TWILIO_AUTH_TOKEN, using node:crypto here), then recordSmsKeyword. Returns
 * the TwiML reply.
 */
export async function receiveTwilioInbound(
  _form: URLSearchParams,
  _signature: string | null,
  _url: string
): Promise<string> {
  throw notImplemented("features/customers/sms-webhook.data.ts#receiveTwilioInbound");
}
