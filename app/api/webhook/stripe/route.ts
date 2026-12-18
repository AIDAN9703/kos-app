import { NextRequest, NextResponse } from "next/server";
import { handleStripeWebhook } from "@/features/payments/payments.data";
import { maintenanceJson, stripeWebhookPaused } from "@/shared/lib/maintenance";
import { apiErrorFrom } from "@/shared/lib/utils/api-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/webhook/stripe
 * Stripe events (checkout, refunds, disputes). A bad
 * signature is a 400; a failure while settling is a 500, so Stripe retries.
 */
export async function POST(request: NextRequest) {
  // Open under MAINTENANCE=1 alone, so payments already in flight still land.
  // MAINTENANCE_WEBHOOKS=1 closes it; Stripe then retries for up to 3 days.
  if (stripeWebhookPaused()) return maintenanceJson();
  try {
    const body = await (await request.blob()).text();
    await handleStripeWebhook(body, request.headers.get("stripe-signature"));
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorFrom(error, "Webhook processing failed");
  }
}
