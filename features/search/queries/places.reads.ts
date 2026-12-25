import { asc, desc, eq, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats } from "@/database/schema";
import type { LiveBoatSpot } from "@/features/search/lib/places";

/** Where each live boat is, and its main photo: featured boats first, in their set order. */
export async function listLiveBoatSpots(q: Queryable): Promise<LiveBoatSpot[]> {
  return q
    .select({
      regionId: boats.regionId,
      lat: sql<number | null>`ST_Y(${boats.location}::geometry)`.mapWith(Number),
      lng: sql<number | null>`ST_X(${boats.location}::geometry)`.mapWith(Number),
      photo: boats.mainImage,
    })
    .from(boats)
    .where(eq(boats.active, true))
    .orderBy(desc(boats.featured), asc(boats.featuredOrder), asc(boats.id));
}
