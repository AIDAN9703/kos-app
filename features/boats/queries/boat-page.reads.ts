import { and, eq, gte, inArray, isNull, lt } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { tripBoats, trips } from "@/database/schema";
import { BOOKED_STAGES } from "@/shared/domain/values";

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
        inArray(trips.stage, [...BOOKED_STAGES, "CANCELLED"])
      )
    );
}
