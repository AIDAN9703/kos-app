import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { captainProfiles, tripBoats, trips, users } from "@/database/schema";
import { DATE_HOLDING_STAGES } from "@/shared/domain/values";
import type { CaptainFacts, CaptainTrip } from "../domain/captain-fit";

/** The picker's reads: who can captain, and where each captain already is. */

/**
 * Captains staff can put on a boat: an ACTIVE captain profile on an active
 * account that holds the captain role and isn't deactivated, the same login
 * rule assignCaptain checks (captain-checks.ts), so the picker never offers
 * someone it would refuse. At most 200, by last name.
 */
export async function listAssignableCaptains(q: Queryable): Promise<CaptainFacts[]> {
  const rows = await q
    .select({
      userId: users.id,
      name: users.name,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      licenseExpiry: captainProfiles.licenseExpiry,
      maxPassengers: captainProfiles.maxPassengers,
    })
    .from(captainProfiles)
    .innerJoin(users, eq(users.id, captainProfiles.userId))
    .where(
      and(
        eq(captainProfiles.status, "ACTIVE"),
        eq(users.status, "ACTIVE"),
        // hasRoleSql("captain") and notDeactivatedSql() (user-access.service),
        // written out: a query can't import a service.
        sql`'captain' = ANY(string_to_array(${users.role}, ','))`,
        sql`${users.banned} IS NOT TRUE`
      )
    )
    .orderBy(asc(users.lastName), asc(users.firstName), asc(users.id))
    .limit(200);
  return rows.map((r) => ({
    userId: r.userId,
    name: r.name.trim() || [r.firstName, r.lastName].filter(Boolean).join(" ").trim() || r.email,
    email: r.email,
    licenseExpiry: r.licenseExpiry,
    maxPassengers: r.maxPassengers,
  }));
}

/**
 * Every captained trip boat that overlaps [from, to) on a trip holding its
 * dates (Quoted, Reserved, Confirmed: the stages rule 12.2 and
 * findCaptainClashes count). Dropped boats don't count.
 */
export async function listCaptainTripsBetween(
  q: Queryable,
  from: Date,
  to: Date
): Promise<CaptainTrip[]> {
  const rows = await q
    .select({
      captainUserId: tripBoats.captainUserId,
      tripBoatId: tripBoats.id,
      tripNumber: trips.number,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
    })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .where(
      and(
        isNotNull(tripBoats.captainUserId),
        isNull(tripBoats.removedAt),
        inArray(trips.stage, [...DATE_HOLDING_STAGES]),
        lt(tripBoats.startsAt, to),
        gt(tripBoats.endsAt, from)
      )
    )
    .orderBy(asc(tripBoats.startsAt), asc(tripBoats.id));
  return rows.map((r) => ({ ...r, captainUserId: r.captainUserId! }));
}
