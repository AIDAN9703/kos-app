import { regionNameIn } from "@/features/settings/domain/regions";
import type { RegionId } from "@/shared/domain/values";

/**
 * Where a boat is (pure, client-safe). Three facts say it: the label guests
 * read, its region (its clock) and its map point. Each is saved on its own,
 * so they can disagree; placeWarning says when they do.
 */

export interface MapPoint {
  lat: number;
  lng: number;
}

/** The label as guests read it; null when it's blank or only says there is none ("N/A"). */
export function placeLabel(label: string | null | undefined): string | null {
  const text = label?.trim();
  return !text || /^n\/?a$/i.test(text) ? null : text;
}

/** Further than this from the region's other boats is probably another place (Miami to Key West is 130). */
const FAR_MILES = 150;

/**
 * What doesn't add up about where a boat is, for staff to look at; null when
 * nothing does. Its label names another region ("Cap Cana, Dominican
 * Republic" on a Miami boat), or its map point is far from the region's other
 * live boats (`others`). It never stops a save: a region can be wide.
 */
export function placeWarning(
  boat: { locationLabel: string | null; regionId: RegionId | null; point: MapPoint | null },
  regions: readonly { id: RegionId; name: string }[],
  others: readonly MapPoint[]
): string | null {
  if (!boat.regionId) return null;
  const own = regionNameIn(regions, boat.regionId);
  const label = words(boat.locationLabel ?? "");
  const named = regions.find((r) => r.id !== boat.regionId && label.includes(words(r.name)));
  if (named && !label.includes(words(own)))
    return `The location says ${named.name}, but the region is ${own}.`;

  if (!boat.point || others.length === 0) return null;
  // The middle boat, not the average: one misplaced point doesn't move it.
  const middle = { lat: median(others.map((p) => p.lat)), lng: median(others.map((p) => p.lng)) };
  const miles = milesBetween(boat.point, middle);
  if (miles <= FAR_MILES) return null;
  return `The map point is about ${Math.round(miles / 10) * 10} miles from the other boats in ${own}.`;
}

/** Lowercase words between spaces, so "Nice" isn't found in "Venice". */
const words = (text: string): string =>
  ` ${text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** The distance over the earth's surface (haversine). */
function milesBetween(a: MapPoint, b: MapPoint): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
}
