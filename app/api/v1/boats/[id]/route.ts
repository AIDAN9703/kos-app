import { NextRequest, NextResponse } from "next/server";
import { getPublicBoat } from "@/features/boats/boat.data";
import { regionNames, toApiBoat } from "@/features/boats/domain/boat-api";
import { getBoatBookingOptions } from "@/features/payments/checkout.data";
import { getRegionChoices } from "@/features/settings/regions.data";
import { apiError, apiErrorFrom } from "@/shared/lib/utils/api-helpers";
import { getBaseUrl } from "@/shared/lib/utils/base-url";

/**
 * GET /api/v1/boats/[id]
 * One live boat for the KOS Yachts app (docs/MOBILE.md): what its public page
 * shows, from the same reads (the boat, its booking form's priced lengths and
 * the region names). Its calendar is GET /api/boats/[id]/calendar?month=YYYY-MM.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const boat = await getPublicBoat(id);
    if (!boat) return apiError("That boat isn't listed.", 404);
    const [options, regions] = await Promise.all([getBoatBookingOptions(id), getRegionChoices()]);
    return NextResponse.json(toApiBoat(boat, options, regionNames(regions), getBaseUrl()));
  } catch (error) {
    return apiErrorFrom(error, "Couldn't load the boat.");
  }
}
