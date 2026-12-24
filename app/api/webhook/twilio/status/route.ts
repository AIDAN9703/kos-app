import { NextRequest, NextResponse } from "next/server";
import { receiveTextStatus } from "@/features/customers/sms-webhook.data";
import { maintenanceResponse } from "@/shared/lib/maintenance";
import { apiErrorFrom } from "@/shared/lib/utils/api-helpers";
import { publicUrl } from "@/shared/lib/utils/public-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/webhook/twilio/status?m=<message id>
 * Twilio says what became of a text we sent: it arrived, or why it didn't.
 * 403 for a bad signature. 503 under MAINTENANCE=1.
 */
export async function POST(request: NextRequest) {
  const down = maintenanceResponse(request);
  if (down) return down;

  try {
    const form = new URLSearchParams(await request.text());
    await receiveTextStatus(form, request.headers.get("x-twilio-signature"), publicUrl(request));
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return apiErrorFrom(error, "Text status not processed");
  }
}
