import { and, eq, gte, inArray, isNull, lt } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  boats,
  customers,
  ownerAccounts,
  tripBoats,
  tripFigures,
  trips,
  users,
} from "@/database/schema";
import { payLaterSql, tripTimezoneSql } from "@/features/trips/queries/trip-sql";
import { localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { BOOKED_STAGES } from "@/shared/domain/values";
import { balanceIsClearing, isOverdue } from "@/shared/money";
import type { DepartureFacts } from "../domain/today";

/**
 * Upcoming trips' reads (PORTALS 9.1): the boats leaving soon with what each
 * still needs. Hidden Instant Book trips (still in checkout) are in none.
 * Nothing here checks access.
 */

const DAY_MS = 86_400_000;

/**
 * Boats on booked trips starting between `from` and `to`, with when each
 * ends, its pickup, the boat's photo, the owner's OK, the captain and the
 * trip's money today (its trip_figures row, null while it has none). SQL
 * takes the window; the page keeps the local days it wants (domain/today.ts
 * departureDays).
 */
export async function departures(
  q: Queryable,
  from: Date,
  to: Date,
  now: Date
): Promise<DepartureFacts[]> {
  const rows = await q
    .select({
      tripBoatId: tripBoats.id,
      tripId: trips.id,
      number: trips.number,
      stage: trips.stage,
      timezone: tripTimezoneSql,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
      pickupLocation: tripBoats.pickupLocation,
      guestCount: tripBoats.guestCount,
      ownerConfirmedAt: tripBoats.ownerConfirmedAt,
      boatName: boats.name,
      boatImage: boats.mainImage,
      customerName: customers.name,
      ownerIsHouse: ownerAccounts.isHouse,
      captainFirstName: users.firstName,
      captainName: users.name,
      captainEmail: users.email,
      balanceCents: tripFigures.balanceCents,
      clearingCents: tripFigures.clearingCents,
      dueDate: tripFigures.dueDate,
      dueZone: tripFigures.timezone,
      payLater: payLaterSql,
    })
    .from(trips)
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .innerJoin(tripBoats, eq(tripBoats.tripId, trips.id))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, tripBoats.ownerAccountId))
    .leftJoin(users, eq(users.id, tripBoats.captainUserId))
    .leftJoin(tripFigures, eq(tripFigures.tripId, trips.id))
    .where(
      and(
        inArray(trips.stage, BOOKED_STAGES),
        eq(trips.hiddenUntilPaid, false),
        isNull(tripBoats.removedAt),
        gte(tripBoats.startsAt, from),
        lt(tripBoats.startsAt, to)
      )
    );
  return rows.map((r) => {
    // "Capt. Luis": the captain's first name, as the chip says it.
    const captain = r.captainEmail
      ? r.captainFirstName?.trim() || r.captainName?.trim().split(/\s+/)[0] || r.captainEmail
      : null;
    return {
      tripBoatId: r.tripBoatId,
      tripId: r.tripId,
      tripRef: formatTripRef(r.number),
      stage: r.stage,
      boatName: r.boatName,
      boatImage: r.boatImage,
      startsAt: r.startsAt,
      endsAt: r.endsAt,
      pickupLocation: r.pickupLocation?.trim() || null,
      timezone: r.timezone,
      guestCount: r.guestCount,
      customerName: r.customerName,
      ownerIsHouse: r.ownerIsHouse,
      ownerOk: r.ownerConfirmedAt !== null,
      captainName: captain,
      balanceCents: r.balanceCents,
      // Today in the zone the due date was cut in, as To collect judges it.
      overdue:
        r.balanceCents !== null &&
        r.dueZone !== null &&
        isOverdue({
          dueDate: r.dueDate,
          today: localDate(now, r.dueZone),
          balanceCents: r.balanceCents,
          clearingCents: r.clearingCents ?? 0,
          payLater: r.payLater,
          stage: r.stage,
        }),
      // A bank payment on its way covers what's left: the chip says so, not "due".
      clearing:
        r.balanceCents !== null &&
        balanceIsClearing({
          balanceCents: r.balanceCents,
          clearingCents: r.clearingCents ?? 0,
        }),
    };
  });
}

/** The window a `days`-day list reads: a day of margin either side for time zones. */
export function departureWindow(now: Date, days: number): { from: Date; to: Date } {
  return {
    from: new Date(now.getTime() - DAY_MS),
    to: new Date(now.getTime() + (days + 1) * DAY_MS),
  };
}
