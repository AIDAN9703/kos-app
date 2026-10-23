import { NextRequest } from "next/server";
import { getBoatTiers } from "@/features/boats/boat.data";
import { apiSuccess, apiErrorFrom } from "@/shared/lib/utils/api-helpers";

/**
 * GET /api/admin/boats/[id]/pricing-tiers
 * @deprecated The old trip editor's tiers (dollars), worked out from the
 * boat's rates. Wave 4 deletes the old editor and this route with it.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    return apiSuccess(await getBoatTiers(id));
  } catch (error) {
    return apiErrorFrom(error, "Couldn't load the boat's rates.");
  }
}
