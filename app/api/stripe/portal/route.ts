import { NextResponse } from "next/server";
import { openMyBillingPortal } from "@/features/profile/profile.data";
import { apiErrorFrom } from "@/shared/lib/utils/api-helpers";

export const dynamic = "force-dynamic";

/**
 * POST /api/stripe/portal
 * A Stripe customer portal session for the signed-in guest's card payments
 * and saved cards (their customer's Stripe customer). Returns its URL; 404
 * when they've never paid by card.
 */
export async function POST() {
  try {
    return NextResponse.json({ url: await openMyBillingPortal() });
  } catch (error) {
    return apiErrorFrom(error, "Failed to create billing portal session");
  }
}
