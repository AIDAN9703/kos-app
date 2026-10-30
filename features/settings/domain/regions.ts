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

/** What a switched-off region refuses: a new record of this kind there. */
export type RegionNewRecord = "trips" | "leads" | "boats";

/**
 * Why a new trip, lead or boat can't go into the region, or null when it can.
 * Only an off region refuses; an unknown or empty region is checked elsewhere.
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
 * "Europe/Athens" → "Eastern European time". The zone's id when it has no
 * name (a bare offset).
 */
export function timezoneWords(timezone: string): string {
  try {
    const name = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      timeZoneName: "longGeneric",
    })
      .formatToParts(new Date(Date.UTC(2026, 0, 1)))
      .find((part) => part.type === "timeZoneName")?.value;
    if (!name || /^GMT/.test(name)) return timezone;
    return name.replace(/ Time$/, " time");
  } catch {
    return timezone;
  }
}
