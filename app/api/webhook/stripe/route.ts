import { NextRequest, NextResponse } from "next/server";
import { handleStripeWebhook } from "@/features/payments/stripe-webhook.data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/webhook/stripe
 * Every Stripe event (checkout, refunds, disputes, Connect) → the one handler
 * (ARCHITECTURE 4.9). 400 for a bad signature; 500 when handling failed, so
 * Stripe retries.
 */
export async function POST(request: NextRequest) {
  let status: 200 | 400 | 500;
  try {
    // The raw body, byte for byte as Stripe signed it.
    const body = await request.text();
    ({ status } = await handleStripeWebhook(body, request.headers.get("stripe-signature")));
  } catch (error) {
    console.error("[Webhook] Stripe event not processed:", error);
    status = 500;
  }
  return NextResponse.json({ received: status === 200 }, { status });
}
