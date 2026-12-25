import type { RegionId } from "@/shared/domain/values";

/**
 * The places the site offers (pure, client-safe): the menu, the footer, the
 * home page's tiles and a search that found nothing all show this one list,
 * so a place opens the same search wherever it's clicked, headed with its own
 * name.
 *
 * A region is a place by itself, from its row: one that staff add in Settings
 * > Regions shows up here with its first live boat. The towns below are the
 * exception. They sit inside one region (Florida's coast is all Miami), so
 * each is searched by its area on the map.
 */
export interface Place {
  label: string;
  /** The search it opens. */
  href: string;
  /** A photo of one of its boats, for a tile of a place that has no photo of its own. */
  photo: string | null;
}

/** A live boat, as a place counts it. */
export interface LiveBoatSpot {
  regionId: RegionId | null;
  lat: number | null;
  lng: number | null;
  photo: string | null;
}

interface Box {
  ne_lat: number;
  ne_lng: number;
  sw_lat: number;
  sw_lng: number;
}

/** `near` heads the results and fills in Where, written as Google writes the town out. */
const TOWNS: { label: string; near: string; box: Box }[] = [
  {
    label: "Miami",
    near: "Miami, FL, USA",
    box: { ne_lat: 25.9213, ne_lng: -80.1229, sw_lat: 25.709, sw_lng: -80.3187 },
  },
  {
    label: "Fort Lauderdale",
    near: "Fort Lauderdale, FL, USA",
    box: { ne_lat: 26.212, ne_lng: -80.0959, sw_lat: 26.0705, sw_lng: -80.2038 },
  },
  {
    label: "Naples",
    near: "Naples, FL, USA",
    box: { ne_lat: 26.2113, ne_lng: -81.7666, sw_lat: 26.0789, sw_lng: -81.8204 },
  },
  {
    label: "West Palm Beach",
    near: "West Palm Beach, FL, USA",
    box: { ne_lat: 27.2793, ne_lng: -79.7419, sw_lat: 26.3108, sw_lng: -80.4135 },
  },
];

const searchHref = (params: Record<string, string | number>) =>
  `/boats/search?${new URLSearchParams(
    Object.entries(params).map(([key, value]) => [key, String(value)])
  )}`;

const townHref = ({ near, box }: (typeof TOWNS)[number]) => searchHref({ near, ...box });

/** The towns alone, for a menu that couldn't be told which places have boats (menuWithPlaces). */
export const TOWN_LINKS = TOWNS.map((town) => ({ label: town.label, href: townHref(town) }));

const isIn = (box: Box, boat: LiveBoatSpot) =>
  boat.lat !== null &&
  boat.lng !== null &&
  boat.lat >= box.sw_lat &&
  boat.lat <= box.ne_lat &&
  boat.lng >= box.sw_lng &&
  boat.lng <= box.ne_lng;

/**
 * The places that have live boats, so none is offered with nothing behind it:
 * the towns, then the regions in their order. A region with a town of the
 * same name isn't listed twice (Miami is the town). Each place's photo is its
 * first boat's.
 */
export function placesWithBoats(
  boats: readonly LiveBoatSpot[],
  regions: readonly { id: RegionId; name: string; isActive: boolean }[]
): Place[] {
  const place = (label: string, href: string, here: LiveBoatSpot[]): Place[] =>
    here.length === 0
      ? []
      : [{ label, href, photo: here.find((boat) => boat.photo)?.photo ?? null }];

  const towns = TOWNS.flatMap((town) =>
    place(
      town.label,
      townHref(town),
      boats.filter((boat) => isIn(town.box, boat))
    )
  );
  const taken = new Set(towns.map((town) => town.label));
  return [
    ...towns,
    ...regions
      .filter((region) => region.isActive && !taken.has(region.name))
      .flatMap((region) =>
        place(
          region.name,
          searchHref({ region: region.id }),
          boats.filter((boat) => boat.regionId === region.id)
        )
      ),
  ];
}
