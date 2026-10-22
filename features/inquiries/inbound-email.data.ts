import "server-only";

import { notImplemented } from "@/shared/lib/errors";

/**
 * app/api/inbound-email: a marketplace notification forwarded by Resend
 * (signed with svix) → ingestMarketplaceEmailFlow. Replaces
 * features/bookings/inbound-email.data.ts.
 */
export async function receiveInboundEmail(
  _payload: string,
  _headers: Headers
): Promise<Record<string, unknown>> {
  throw notImplemented("features/inquiries/inbound-email.data.ts#receiveInboundEmail");
}
