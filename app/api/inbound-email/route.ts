import { NextResponse } from "next/server";
import { receiveInboundEmail } from "@/features/inquiries/inbound-email.data";
import { apiErrorFrom } from "@/shared/lib/utils/api-helpers";

export const runtime = "nodejs";

/**
 * POST /api/inbound-email
 * Marketplace notification emails forwarded by Resend (signed with svix) →
 * storeInboundEmail, then ingestMarketplaceEmailFlow (ARCHITECTURE 11.15). A
 * failed ingest answers 500, so Resend delivers the email again.
 */
export async function POST(request: Request) {
  try {
    return NextResponse.json(await receiveInboundEmail(await request.text(), request.headers));
  } catch (error) {
    return apiErrorFrom(error, "Inbound email not processed");
  }
}
