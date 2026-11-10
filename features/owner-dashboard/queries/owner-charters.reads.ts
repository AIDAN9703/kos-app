import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats, customers, ownerPayouts, tripBoats, trips } from "@/database/schema";
import { tripTimezoneSql } from "@/features/trips/queries/trip-sql";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { TripStage } from "@/shared/domain/values";
import type { OwnerTripRow } from "../owner.types";

/**
 * The owner portal's money-side charter reads (the Owner role only; the door
 * checks). Not access-checked: owner.data.ts passes an account the signed-in
 * person belongs to. The guest only by name, as the charter list shows it.
 */

const OWNER_STAGES: TripStage[] = ["RESERVED", "CONFIRMED", "COMPLETED", "CANCELLED"];

/**
 * The account's boats that staff dropped from a booked trip (rule 7.5) but
 * that still carry owner pay or payout rows: the owner's share is handled
 * like a cancellation, so it belongs on their statement. listOwnerTripBoats
 * leaves dropped boats out. `payout` is null: the door takes the position
 * from payoutLines.
 */
export async function droppedOwnerTripBoats(
  q: Queryable,
  ownerAccountId: string,
  f: { boatId?: string } = {}
): Promise<OwnerTripRow[]> {
  const rows = await q
    .select({
      tripBoatId: tripBoats.id,
      number: trips.number,
      stage: trips.stage,
      boatId: tripBoats.boatId,
      boatName: boats.name,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
      timezone: tripTimezoneSql,
      guestName: customers.name,
      guestCount: tripBoats.guestCount,
      occasion: trips.occasion,
      ownerPayCents: tripBoats.ownerPayCents,
    })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .where(
      and(
        eq(tripBoats.ownerAccountId, ownerAccountId),
        isNotNull(tripBoats.removedAt),
        eq(trips.hiddenUntilPaid, false),
        inArray(trips.stage, OWNER_STAGES),
        or(
          isNotNull(tripBoats.ownerPayCents),
          sql`exists (select 1 from ${ownerPayouts} p where p.trip_boat_id = ${tripBoats.id})`
        ),
        f.boatId ? eq(tripBoats.boatId, f.boatId) : undefined
      )
    );
  return rows.map((r) => ({
    tripBoatId: r.tripBoatId,
    tripRef: formatTripRef(r.number),
    stage: r.stage,
    boatId: r.boatId,
    boatName: r.boatName,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    timezone: r.timezone,
    guestName: r.guestName,
    guestCount: r.guestCount,
    occasion: r.occasion,
    ownerPayCents: r.ownerPayCents,
    payout: null,
  }));
}

/**
 * What reached this owner's bank for each trip boat: PAID rows (less what
 * was pulled back) recorded to this account. A payout position counts every
 * owner's PAID rows, so after a boat is moved to the right owner the money
 * the previous one got would otherwise read as theirs.
 */
export async function paidToOwnerByTripBoat(
  q: Queryable,
  ownerAccountId: string,
  tripBoatIds: string[]
): Promise<Map<string, number>> {
  if (tripBoatIds.length === 0) return new Map();
  const rows = await q
    .select({
      tripBoatId: ownerPayouts.tripBoatId,
      cents: sql<number>`coalesce(sum(${ownerPayouts.amountCents} - ${ownerPayouts.reversedCents}), 0)`.mapWith(
        Number
      ),
    })
    .from(ownerPayouts)
    .where(
      and(
        eq(ownerPayouts.ownerAccountId, ownerAccountId),
        eq(ownerPayouts.status, "PAID"),
        inArray(ownerPayouts.tripBoatId, [...new Set(tripBoatIds)])
      )
    )
    .groupBy(ownerPayouts.tripBoatId);
  return new Map(rows.map((r) => [r.tripBoatId, r.cents]));
}
