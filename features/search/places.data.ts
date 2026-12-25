import "server-only";

import { db } from "@/database/client";
import { PUBLIC_BOATS_TAG } from "@/features/boats/boat.data";
import { placesWithBoats, type Place } from "@/features/search/lib/places";
import { listLiveBoatSpots } from "@/features/search/queries/places.reads";
import { listRegionChoices } from "@/features/settings/queries/regions.reads";
import { REGIONS_CACHE_TAG } from "@/features/settings/regions.data";
import { cachedFetch } from "@/shared/lib/utils/general-utils";

/**
 * The places the site offers, each with live boats behind it (lib/places.ts).
 * Public. Cached for an hour, and read again at once when a boat or a region
 * changes. A failed read offers none: it never takes down the page the list is on.
 */
export async function getPlaces(): Promise<Place[]> {
  try {
    return await cachedFetch(
      "places",
      async () => {
        const [boats, regions] = [await listLiveBoatSpots(db), await listRegionChoices(db)];
        return placesWithBoats(boats, regions);
      },
      { tags: [PUBLIC_BOATS_TAG, REGIONS_CACHE_TAG] }
    );
  } catch (error) {
    console.error("Couldn't read the places with boats:", error);
    return [];
  }
}
