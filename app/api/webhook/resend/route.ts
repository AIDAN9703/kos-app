import { NextResponse } from "next/server";
import { receiveResendWebhook } from "@/features/marketing/resend-webhook.data";
import { maintenanceResponse } from "@/shared/lib/maintenance";
import { apiErrorFrom } from "@/shared/lib/utils/api-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/webhook/resend
 * Resend's marketing events (contact.updated, contact.deleted,
 * email.complained): someone unsubscribed, so the customer stops getting
 * marketing email (rule 14.2). Signed with RESEND_WEBHOOK_SECRET; 401 for a
 * bad signature, 500 when recording failed (Resend retries). 503 under
 * MAINTENANCE=1, so Resend sends the event again later.
 */
export async function POST(request: Request) {
  const down = maintenanceResponse(request);
  if (down) return down;

  try {
    await receiveResendWebhook(await request.text(), {
      id: request.headers.get("svix-id") ?? request.headers.get("webhook-id") ?? "",
      timestamp:
        request.headers.get("svix-timestamp") ?? request.headers.get("webhook-timestamp") ?? "",
      signature:
        request.headers.get("svix-signature") ?? request.headers.get("webhook-signature") ?? "",
    });
    return NextResponse.json({ received: true });
  } catch (error) {
    return apiErrorFrom(error, "Webhook failed");
  }
}
