import { NextResponse } from "next/server";
import { unsubscribeByLink } from "@/features/marketing/unsubscribe.data";
import { apiError, apiErrorFrom } from "@/shared/lib/utils/api-helpers";

type Props = { params: Promise<{ token: string }> };

/**
 * POST /api/unsubscribe/[token]
 * A mail app's own Unsubscribe button (Gmail's, Apple Mail's): the welcome email's List-Unsubscribe
 * header names this address, and List-Unsubscribe-Post says one press is enough (RFC 8058). The
 * mail company's servers send it, so it reads no cookie and never redirects: the link's signature
 * is all it goes by.
 */
export async function POST(_request: Request, { params }: Props) {
  try {
    const done = await unsubscribeByLink((await params).token);
    return done
      ? NextResponse.json({ success: true })
      : apiError("That unsubscribe link isn't valid.", 404);
  } catch (error) {
    return apiErrorFrom(error, "Couldn't unsubscribe.");
  }
}

/** A mail app that opens the header's address instead of posting to it gets the page. */
export async function GET(request: Request, { params }: Props) {
  const { token } = await params;
  return NextResponse.redirect(new URL(`/unsubscribe/${encodeURIComponent(token)}`, request.url));
}
