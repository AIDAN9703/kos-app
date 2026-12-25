import {
  parseArrayParam,
  parseNumberParam,
  parseStringParam,
} from "@/shared/lib/utils/search-params-utils";
import { searchAmenity } from "./amenities";
import { CATEGORY_LABELS, type BoatCategory } from "./categories";

/** The URL's place: its name and the box searched. */
const PLACE_KEYS = ["near", "ne_lat", "ne_lng", "sw_lat", "sw_lng", "zoom_level"];

type ActiveFilterTag = {
  id: string;
  label: string;
  /** URL param keys to clear when this tag is removed */
  keys: string[];
};

const formatMoney = (n: number) => `$${n.toLocaleString()}`;

/** `region` is the name of the region in the URL (`?region=`), read on the server; null without one. */
export function getActiveFilterTags(
  searchParams: URLSearchParams,
  region: string | null
): ActiveFilterTag[] {
  const tags: ActiveFilterTag[] = [];

  const minPrice = parseNumberParam(searchParams.get("minPrice"));
  const maxPrice = parseNumberParam(searchParams.get("maxPrice"));
  if (minPrice != null || maxPrice != null) {
    const label =
      minPrice != null && maxPrice != null
        ? `${formatMoney(minPrice)} – ${formatMoney(maxPrice)}`
        : minPrice != null
          ? `From ${formatMoney(minPrice)}`
          : `Up to ${formatMoney(maxPrice!)}`;
    tags.push({ id: "price", label, keys: ["minPrice", "maxPrice"] });
  }

  const minLength = parseNumberParam(searchParams.get("minLength"));
  const maxLength = parseNumberParam(searchParams.get("maxLength"));
  if (minLength != null || maxLength != null) {
    const label =
      minLength != null && maxLength != null
        ? `${minLength}–${maxLength} ft`
        : minLength != null
          ? `${minLength}+ ft`
          : `Up to ${maxLength} ft`;
    tags.push({ id: "length", label, keys: ["minLength", "maxLength"] });
  }

  const minYear = parseNumberParam(searchParams.get("minYear"));
  const maxYear = parseNumberParam(searchParams.get("maxYear"));
  if (minYear != null || maxYear != null) {
    const label =
      minYear != null && maxYear != null
        ? `Built ${minYear}–${maxYear}`
        : minYear != null
          ? `Built ${minYear}+`
          : `Built before ${maxYear}`;
    tags.push({ id: "year", label, keys: ["minYear", "maxYear"] });
  }

  const passengers = parseNumberParam(searchParams.get("passengers"));
  if (passengers != null && passengers > 1) {
    tags.push({
      id: "passengers",
      label: `${passengers}+ guests`,
      keys: ["passengers"],
    });
  }

  for (const category of parseArrayParam(searchParams.get("category"))) {
    const label = CATEGORY_LABELS[category as BoatCategory];
    if (label) tags.push({ id: `category-${category}`, label, keys: ["category"] });
  }

  for (const id of parseArrayParam(searchParams.get("features"))) {
    const amenity = searchAmenity(id);
    if (amenity) tags.push({ id: `feature-${id}`, label: amenity.label, keys: ["features"] });
  }

  if (region) tags.push({ id: "region", label: region, keys: ["region"] });

  // The place is its name and the box searched: clearing one without the other
  // would leave the results limited to a place the page no longer names. A box
  // with no name is one drawn by moving the map ("Search this area").
  const near = parseStringParam(searchParams.get("near"));
  if (near || searchParams.has("ne_lat")) {
    tags.push({ id: "place", label: near ?? "Map area", keys: PLACE_KEYS });
  }

  return tags;
}

/** Remove one filter tag from the current URL params (features/categories need special handling). */
export function removeFilterTag(
  searchParams: URLSearchParams,
  tag: ActiveFilterTag
): Record<string, string | null> {
  const updates: Record<string, string | null> = { page: "1" };

  if (tag.id.startsWith("category-")) {
    const slug = tag.id.replace("category-", "");
    const remaining = parseArrayParam(searchParams.get("category")).filter((c) => c !== slug);
    updates.category = remaining.length > 0 ? remaining.join(",") : null;
    return updates;
  }

  if (tag.id.startsWith("feature-")) {
    const slug = tag.id.replace("feature-", "");
    const remaining = parseArrayParam(searchParams.get("features")).filter((f) => f !== slug);
    updates.features = remaining.length > 0 ? remaining.join(",") : null;
    return updates;
  }

  for (const key of tag.keys) {
    updates[key] = null;
  }

  return updates;
}

export function countActiveFilters(searchParams: URLSearchParams): number {
  let count = 0;
  if (searchParams.has("minPrice") || searchParams.has("maxPrice")) count++;
  if (searchParams.has("minLength") || searchParams.has("maxLength")) count++;
  if (searchParams.has("minYear") || searchParams.has("maxYear")) count++;
  if (searchParams.has("passengers") && (parseNumberParam(searchParams.get("passengers")) ?? 1) > 1)
    count++;
  if (searchParams.has("category")) count++;
  if (searchParams.has("features")) count++;
  return count;
}
