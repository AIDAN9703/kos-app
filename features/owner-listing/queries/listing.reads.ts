import { eq } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats, regions } from "@/database/schema";

/** Where the listing leaves from, as the owner put it, and its region's name (null: another location). */
export async function getListingPlace(
  q: Queryable,
  boatId: string
): Promise<{ locationLabel: string | null; regionName: string | null }> {
  const [row] = await q
    .select({ locationLabel: boats.locationLabel, regionName: regions.name })
    .from(boats)
    .leftJoin(regions, eq(regions.id, boats.regionId))
    .where(eq(boats.id, boatId));
  return row ?? { locationLabel: null, regionName: null };
}
