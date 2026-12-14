import { and, asc, count, eq, gt, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { tripFigures, trips } from "@/database/schema";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { FIGURES_VERSION } from "@/shared/money";

/**
 * Which trips' trip_figures rows can't be trusted yet, for the catch-up, the audit and the
 * count the finance pages print. Nothing here reads a figure.
 */

/** Its figures are behind: stamped, missing, or from older rules. With trip left-joined to trip_figures. */
export const figuresAreBehind = or(
  isNotNull(trips.figuresStaleAt),
  isNull(tripFigures.tripId),
  lt(tripFigures.rulesVersion, FIGURES_VERSION)
);

/** Trips whose row is behind, in id order after `afterId`. */
export async function behindTripIds(
  q: Queryable,
  o: { afterId?: string; limit: number }
): Promise<string[]> {
  const rows = await q
    .select({ id: trips.id })
    .from(trips)
    .leftJoin(tripFigures, eq(tripFigures.tripId, trips.id))
    .where(and(figuresAreBehind, o.afterId ? gt(trips.id, o.afterId) : undefined))
    .orderBy(asc(trips.id))
    .limit(o.limit);
  return rows.map((r) => r.id);
}

/** Every trip id in id order after `afterId`: the audit's pages. */
export async function tripIdsAfter(
  q: Queryable,
  o: { afterId?: string; limit: number }
): Promise<string[]> {
  const rows = await q
    .select({ id: trips.id })
    .from(trips)
    .where(o.afterId ? gt(trips.id, o.afterId) : undefined)
    .orderBy(asc(trips.id))
    .limit(o.limit);
  return rows.map((r) => r.id);
}

/** How many visible trips have figures that can't be trusted yet. Normally 0. */
export async function figuresBehind(q: Queryable): Promise<number> {
  const [row] = await q
    .select({ n: count() })
    .from(trips)
    .leftJoin(tripFigures, eq(tripFigures.tripId, trips.id))
    .where(and(figuresAreBehind, eq(trips.hiddenUntilPaid, false)));
  return row.n;
}

/** "KOS-1042" for each of these trips, to name them in the catch-up's and the audit's output. */
export async function tripRefs(q: Queryable, ids: string[]): Promise<Map<string, string>> {
  const rows = await q
    .select({ id: trips.id, number: trips.number })
    .from(trips)
    .where(inArray(trips.id, ids));
  return new Map(rows.map((r) => [r.id, formatTripRef(r.number)]));
}
