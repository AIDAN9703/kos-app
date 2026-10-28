import { and, asc, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats, tripBoats, trips } from "@/database/schema";
import { OPEN_STAGES } from "@/shared/domain/values";

/**
 * What moving boats to another owner reads (rule 11.8). It lives with the
 * payout queries because moving a trip boat moves who is paid for it.
 */

/** The boats as they are now: who owns each. */
export async function boatOwners(
  q: Queryable,
  boatIds: string[]
): Promise<{ boatId: string; name: string; ownerAccountId: string; instantBook: boolean }[]> {
  if (boatIds.length === 0) return [];
  const rows = await q
    .select({
      boatId: boats.id,
      name: boats.name,
      title: boats.displayTitle,
      ownerAccountId: boats.ownerAccountId,
      instantBook: boats.instantBook,
    })
    .from(boats)
    .where(inArray(boats.id, boatIds))
    .orderBy(asc(boats.id));
  return rows.map((r) => ({
    boatId: r.boatId,
    name: r.title || r.name,
    ownerAccountId: r.ownerAccountId,
    instantBook: r.instantBook,
  }));
}

/**
 * The trip boats of these boats that aren't filed under `toOwnerAccountId`.
 * With `upcomingAfter` (a sale), only the upcoming ones on open trips that
 * are still on their trip: past trips stay with the old owner. Without it (a
 * correction), every one.
 */
export async function tripBoatsToMove(
  q: Queryable,
  f: { boatIds: string[]; toOwnerAccountId: string; upcomingAfter: Date | null }
): Promise<{ tripBoatId: string; tripId: string; boatId: string; fromOwnerAccountId: string }[]> {
  if (f.boatIds.length === 0) return [];
  return q
    .select({
      tripBoatId: tripBoats.id,
      tripId: tripBoats.tripId,
      boatId: tripBoats.boatId,
      fromOwnerAccountId: tripBoats.ownerAccountId,
    })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .where(
      and(
        inArray(tripBoats.boatId, f.boatIds),
        ne(tripBoats.ownerAccountId, f.toOwnerAccountId),
        f.upcomingAfter
          ? and(
              gt(tripBoats.startsAt, f.upcomingAfter),
              inArray(trips.stage, [...OPEN_STAGES]),
              isNull(tripBoats.removedAt)
            )
          : undefined
      )
    )
    .orderBy(asc(tripBoats.tripId), asc(tripBoats.id));
}
