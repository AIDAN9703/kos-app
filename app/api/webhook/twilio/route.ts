import { NextRequest, NextResponse } from "next/server";
import { receiveTwilioInbound } from "@/features/customers/sms-webhook.data";
import { maintenanceResponse } from "@/shared/lib/maintenance";
import { apiErrorFrom } from "@/shared/lib/utils/api-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The URL Twilio posted to, which its signature covers. Behind Vercel (or a
 * tunnel in development) the forwarded host and scheme are the public ones.
 */
function publicUrl(request: NextRequest): string {
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (proto) url.protocol = `${proto}:`;
  if (host) {
    // The host setter keeps the old port when the new host has none.
    url.port = "";
    url.host = host;
  }
  return url.toString();
}

/**
 * POST /api/webhook/twilio
 * Texts guests send to the KOS Yachts number (the Messaging webhook in the
 * Twilio console). STOP and START update the guest's text opt-out (rule
 * 14.1); Twilio sends the keyword replies itself, so the answer is empty
 * TwiML. 403 for a bad signature; 500 when recording failed. 503 under
 * MAINTENANCE=1.
 */
export async function POST(request: NextRequest) {
  const down = maintenanceResponse(request);
  if (down) return down;

  try {
    const form = new URLSearchParams(await request.text());
    const twiml = await receiveTwilioInbound(
      form,
      request.headers.get("x-twilio-signature"),
      publicUrl(request)
    );
    return new NextResponse(twiml, {
      status: 200,
      headers: { "Content-Type": "text/xml; charset=utf-8" },
    });
  } catch (error) {
    return apiErrorFrom(error, "Inbound text not processed");
  }
}
