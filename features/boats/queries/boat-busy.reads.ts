import { and, asc, eq, gt, gte, inArray, isNull, or, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats, busyTimes, tripBoats, trips } from "@/database/schema";
import { tripTimezoneSql } from "@/features/trips/queries/trip-sql";
import { BLOCK_KINDS, OPEN_STAGES, type RegionId } from "@/shared/domain/values";

const MINUTE_MS = 60_000;

/** The boat's region and turnaround as they stand, or null when there's no such boat. Not locked. */
export async function getRegionAndTurnaround(
  q: Queryable,
  boatId: string
): Promise<{ regionId: RegionId | null; turnaroundMinutes: number } | null> {
  const [row] = await q
    .select({ regionId: boats.regionId, turnaroundMinutes: boats.turnaroundMinutes })
    .from(boats)
    .where(eq(boats.id, boatId));
  return row ?? null;
}

/**
 * The boat's trip busy rows that guard time now, or would with
 * `turnaroundMinutes` of padding: their busy_until, or their end plus that
 * turnaround, is still ahead. With their trips, in trip boat id order.
 * Blocks (no trip) and expired holds (cleared before any booking) aren't
 * included.
 */
export async function tripBusyToRepad(
  q: Queryable,
  boatId: string,
  now: Date,
  turnaroundMinutes: number
): Promise<{ tripBoatId: string; tripId: string; endsAt: Date; busyUntil: Date }[]> {
  return q
    .select({
      tripBoatId: tripBoats.id,
      tripId: tripBoats.tripId,
      endsAt: busyTimes.endsAt,
      busyUntil: busyTimes.busyUntil,
    })
    .from(busyTimes)
    .innerJoin(tripBoats, eq(tripBoats.id, busyTimes.tripBoatId))
    .where(
      and(
        eq(busyTimes.boatId, boatId),
        or(isNull(busyTimes.expiresAt), gte(busyTimes.expiresAt, now)),
        or(
          gt(busyTimes.busyUntil, now),
          gt(busyTimes.endsAt, new Date(now.getTime() - turnaroundMinutes * MINUTE_MS))
        )
      )
    )
    .orderBy(asc(tripBoats.id));
}

/** A time the boat has on an open trip, with what a move to another region reads of the trip. */
export interface OpenTripOnBoat {
  tripId: string;
  number: number;
  /** An Instant Book still at checkout: staff don't see the trip yet. */
  hidden: boolean;
  regionId: RegionId | null;
  /** The trip's clock (tripTimezoneSql). */
  timezone: string;
  /** Another boat is still on the trip too. */
  shared: boolean;
  startsAt: Date;
  endsAt: Date;
}

/**
 * The open trips (Requested to Confirmed, whenever they are, checkouts included) this boat is
 * still on, by start. A trip that has the boat twice is listed twice. Holds need no read of their
 * own: a hold is always an open trip's.
 */
export async function openTripsOn(q: Queryable, boatId: string): Promise<OpenTripOnBoat[]> {
  return q
    .select({
      tripId: trips.id,
      number: trips.number,
      hidden: trips.hiddenUntilPaid,
      regionId: trips.regionId,
      timezone: tripTimezoneSql,
      shared: sql<boolean>`exists (
        select 1 from trip_boat other
         where other.trip_id = "trip"."id" and other.removed_at is null
           and other.boat_id <> ${boatId})`,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
    })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .where(
      and(
        eq(tripBoats.boatId, boatId),
        isNull(tripBoats.removedAt),
        inArray(trips.stage, [...OPEN_STAGES])
      )
    )
    .orderBy(asc(tripBoats.startsAt), asc(tripBoats.id));
}

/**
 * The boat's blocks that haven't ended, by start: staff's and its owner's. Imported calendars'
 * events aren't here (they're another table's), nor KOS's to change.
 */
export async function blocksAhead(
  q: Queryable,
  boatId: string,
  now: Date
): Promise<{ startsAt: Date; endsAt: Date }[]> {
  return q
    .select({ startsAt: busyTimes.startsAt, endsAt: busyTimes.endsAt })
    .from(busyTimes)
    .where(
      and(
        eq(busyTimes.boatId, boatId),
        inArray(busyTimes.kind, [...BLOCK_KINDS]),
        gt(busyTimes.endsAt, now)
      )
    )
    .orderBy(asc(busyTimes.startsAt), asc(busyTimes.id));
}
