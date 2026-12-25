import { zoneCity } from "@/shared/domain/zone";
import type { RegionId } from "@/shared/domain/values";
import type { RegionSeason } from "../settings.types";

/**
 * Turning a region off takes it out of the region lists the data layer
 * reads (the statement run's time zones, the dashboard's regions) and out of
 * every region picker, and the server refuses new trips, leads and boats
 * there (regionClosedMessage). Trips, leads and boats already in it keep
 * their region either way.
 */

/**
 * What a region picker offers: the active regions, in their order. The one
 * already chosen stays in the list even when it's off, so a boat, lead or
 * filter in an off region still shows it; nothing else that's off is offered.
 */
export function pickableRegions<R extends { id: string; isActive: boolean }>(
  regions: readonly R[],
  current?: string | null
): R[] {
  return regions.filter((r) => r.isActive || r.id === current);
}

/** The region's name from the list, or its id when the list doesn't have it. */
export function regionNameIn(regions: readonly { id: string; name: string }[], id: string): string {
  return regions.find((r) => r.id === id)?.name ?? id;
}

/** Why a region can't be turned off now, or null when it can. */
export function regionOffBlocker(region: { name: string; liveBoatCount: number }): string | null {
  const n = region.liveBoatCount;
  if (n <= 0) return null;
  return `${region.name} has ${n} live boat${n === 1 ? "" : "s"}. Hide ${n === 1 ? "it" : "them"} or move ${n === 1 ? "it" : "them"} to another region first.`;
}

/** "Dominican Republic" → "dominican-republic": a region's id, made once from its first name. Empty when nothing is left. */
export function regionIdFrom(name: string): RegionId {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replaceAll(" ", "-");
}

/** The id, or the id with the first free number after it, when another region already has it. */
export function freeRegionId(id: RegionId, taken: readonly RegionId[]): RegionId {
  if (!taken.includes(id)) return id;
  let n = 2;
  while (taken.includes(`${id}-${n}`)) n += 1;
  return `${id}-${n}`;
}

/**
 * Why the region's time zone can't change, or null when it can. Trips are stored as moments, so a
 * new zone would move the hour of every one of them: a region with a boat or a trip keeps its zone.
 */
export function timezoneLock(region: { boatCount: number; tripCount: number }): string | null {
  return region.boatCount > 0 || region.tripCount > 0
    ? "Fixed once a region has boats or trips. For another time zone, add a region and move the boats."
    : null;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** 5 → "May". */
export const monthName = (month: number): string => MONTHS[month - 1];

/** "May to October", or "All year". */
export function seasonWords({ seasonFrom, seasonTo }: RegionSeason): string {
  if (seasonFrom === null || seasonTo === null) return "All year";
  return seasonFrom === seasonTo
    ? monthName(seasonFrom)
    : `${monthName(seasonFrom)} to ${monthName(seasonTo)}`;
}

/** True when boats go out there in that month (1 to 12). November to April runs over New Year. */
export function inSeason({ seasonFrom, seasonTo }: RegionSeason, month: number): boolean {
  if (seasonFrom === null || seasonTo === null) return true;
  return seasonFrom <= seasonTo
    ? month >= seasonFrom && month <= seasonTo
    : month >= seasonFrom || month <= seasonTo;
}

/** What a switched-off region refuses: a new record of this kind there. */
export type RegionNewRecord = "trips" | "leads" | "boats";

/**
 * Why a new trip, lead or boat can't go into the region, or null when it can.
 * Only an off region refuses; one that isn't there is assertRegionTakesNew's to refuse.
 * Staff are told where to turn it back on.
 */
export function regionClosedMessage(
  region: { name: string; isActive: boolean } | null,
  what: RegionNewRecord,
  audience: "staff" | "public"
): string | null {
  if (!region || region.isActive) return null;
  const why = `KOS isn't taking new ${what} in ${region.name} right now.`;
  return audience === "staff" ? `${why} Turn it on in Settings > Regions first.` : why;
}

/**
 * A region's clock in words: "America/New_York" → "Eastern time",
 * "Europe/Athens" → "Eastern European time". Where the zone has no name, its
 * city's: "Dubai time". The id itself when it isn't a time zone.
 */
export function timezoneWords(timezone: string): string {
  try {
    const name = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      timeZoneName: "longGeneric",
    })
      .formatToParts(new Date(Date.UTC(2026, 0, 1)))
      .find((part) => part.type === "timeZoneName")?.value;
    if (!name || /^GMT/.test(name)) return `${zoneCity(timezone)} time`;
    return name.replace(/ Time$/, " time");
  } catch {
    return timezone;
  }
}
