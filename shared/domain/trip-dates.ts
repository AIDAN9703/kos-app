/**
 * A trip's dates, worked out from its boats. Two meanings, two names: the
 * schedule's (tripSpan: boats still on the trip) and the reports' (sailsAt:
 * those, else any boat). trip-sql.ts holds the same rules in SQL.
 */

export interface BoatTimes {
  startsAt: Date;
  endsAt: Date;
  removedAt: Date | null;
}

/**
 * The first start and the last end of the boats still on the trip; null when none is left.
 * The schedule's meaning: due dates, alerts, lists, the commission's payable day.
 */
export function tripSpan(
  boats: readonly BoatTimes[]
): { firstStartAt: Date; lastEndAt: Date } | null {
  const active = boats.filter((b) => b.removedAt === null);
  if (active.length === 0) return null;
  return {
    firstStartAt: new Date(Math.min(...active.map((b) => b.startsAt.getTime()))),
    lastEndAt: new Date(Math.max(...active.map((b) => b.endsAt.getTime()))),
  };
}

/**
 * The boats a report judges a trip by: those still on it, else all of them (every boat was
 * dropped). The app can't reach that state today (drop-trip-boat refuses the last boat), but
 * no constraint forbids it, and a report must not lose the money.
 */
export function countedBoats<T extends { removedAt: Date | null }>(
  boats: readonly T[]
): readonly T[] {
  const onTrip = boats.filter((b) => b.removedAt === null);
  return onTrip.length > 0 ? onTrip : boats;
}

/** When a report says the trip sails: the first start of countedBoats. Null only with no boat row. */
export function sailsAt(boats: readonly Pick<BoatTimes, "startsAt" | "removedAt">[]): Date | null {
  const counted = countedBoats(boats);
  if (counted.length === 0) return null;
  return new Date(Math.min(...counted.map((b) => b.startsAt.getTime())));
}
