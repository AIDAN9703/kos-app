import { and, eq, gt, gte, inArray, isNull, lt } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { tripBoats, trips } from "@/database/schema";
import { MONEY_STAGES, OPEN_STAGES } from "@/shared/domain/values";

/**
 * The boat's places on trips that start in [from, to) and count toward its
 * figures: booked trips, and cancelled ones (what KOS kept). Boats dropped
 * from a trip are left out.
 */
export async function listBoatTripBoatsIn(
  q: Queryable,
  boatId: string,
  range: { from: Date; to: Date }
): Promise<{ tripId: string; tripBoatId: string }[]> {
  return q
    .select({ tripId: tripBoats.tripId, tripBoatId: tripBoats.id })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .where(
      and(
        eq(tripBoats.boatId, boatId),
        isNull(tripBoats.removedAt),
        gte(tripBoats.startsAt, range.from),
        lt(tripBoats.startsAt, range.to),
        inArray(trips.stage, MONEY_STAGES)
      )
    );
}

/**
 * Whether selling the boat would move owner pay: one of its places on an
 * open trip still to start has owner pay set, so a sale moves it to the new
 * owner (the trip boats changeBoatOwner moves, and carriesOwnerPay). Moving
 * that is owner:move-boats', so the boat page offers Set owner to anyone else
 * only without it. A yes or no, never an amount.
 */
export async function saleMovesOwnerPay(q: Queryable, boatId: string, now: Date): Promise<boolean> {
  const [row] = await q
    .select({ id: tripBoats.id })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .where(
      and(
        eq(tripBoats.boatId, boatId),
        isNull(tripBoats.removedAt),
        gt(tripBoats.startsAt, now),
        inArray(trips.stage, [...OPEN_STAGES]),
        gt(tripBoats.ownerPayCents, 0)
      )
    )
    .limit(1);
  return row !== undefined;
}
