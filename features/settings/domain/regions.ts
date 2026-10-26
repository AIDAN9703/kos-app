/**
 * Turning a region off takes it out of the region lists the data layer
 * reads (the statement run's time zones, the dashboard's regions) and out of
 * every region picker. Trips, leads and boats keep their region either way.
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
