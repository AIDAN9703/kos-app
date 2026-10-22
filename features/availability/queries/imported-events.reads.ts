import { and, asc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  boatExternalCalendarEvents,
  boatExternalCalendars,
  boats,
  events,
  regions,
  tripBoats,
  trips,
} from "@/database/schema";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { OPEN_STAGES } from "@/shared/domain/values";
import { BOAT_TIMEZONE_FALLBACK } from "./busy-time.reads";

/**
 * Reads of imported (iCal) calendars and their events. An imported event
 * holds the boat until its end plus the boat's turnaround (rule 10.1), the
 * same padding every busy_time row gets.
 */

/** An imported calendar event that overlaps a trip boat's time. */
export interface ImportClash {
  boatId: string;
  uid: string | null;
  summary: string | null;
  startsAt: Date;
  endsAt: Date;
}

/** An import clash on one trip boat, with what the flag and the team alert show. */
export interface TripImportClash extends ImportClash {
  tripBoatId: string;
  tripId: string;
  tripRef: string;
  boatName: string;
  timezone: string;
}

/**
 * The key a clash is flagged under: the event's uid and start. Event ids
 * change on every re-sync, so they can't be the key (ARCHITECTURE 5.3).
 */
export function importClashKey(c: { uid: string | null; startsAt: Date }): string {
  return `${c.uid ?? "none"}:${c.startsAt.toISOString()}`;
}

/** Events of the boats' enabled calendars that overlap these windows, turnaround included. */
export async function findImportClashes(
  q: Queryable,
  windows: { boatId: string; startsAt: Date; busyUntil: Date }[]
): Promise<ImportClash[]> {
  if (windows.length === 0) return [];
  const e = boatExternalCalendarEvents;
  const paddedEnd = sql`${e.endTime} + make_interval(mins => ${boats.turnaroundMinutes})`;
  return q
    .select({
      boatId: e.boatId,
      uid: e.uid,
      summary: e.summary,
      startsAt: e.startTime,
      endsAt: e.endTime,
    })
    .from(e)
    .innerJoin(
      boatExternalCalendars,
      and(
        eq(boatExternalCalendars.id, e.externalCalendarId),
        eq(boatExternalCalendars.syncEnabled, true)
      )
    )
    .innerJoin(boats, eq(boats.id, e.boatId))
    .where(
      or(
        ...windows.map((w) =>
          and(
            eq(e.boatId, w.boatId),
            lt(e.startTime, w.busyUntil),
            sql`${paddedEnd} > ${w.startsAt}`
          )
        )
      )
    )
    .orderBy(asc(e.boatId), asc(e.startTime), asc(e.id));
}

/**
 * After a sync: imported events that now overlap the boat's open trip boats,
 * not yet flagged. Open means REQUESTED to CONFIRMED, not removed, not ended,
 * and not a hidden Instant Book checkout (a payment landing checks those).
 * Flagged means a trip.import_clash event with the same key (importClashKey).
 */
export async function newImportClashesForBoat(
  q: Queryable,
  boatId: string,
  now: Date
): Promise<TripImportClash[]> {
  const e = boatExternalCalendarEvents;
  const turnaround = sql`make_interval(mins => ${boats.turnaroundMinutes})`;
  const rows = await q
    .select({
      boatId: e.boatId,
      uid: e.uid,
      summary: e.summary,
      startsAt: e.startTime,
      endsAt: e.endTime,
      tripBoatId: tripBoats.id,
      tripId: tripBoats.tripId,
      tripNumber: trips.number,
      boatName: boats.name,
      timezone: regions.timezone,
    })
    .from(e)
    .innerJoin(
      boatExternalCalendars,
      and(
        eq(boatExternalCalendars.id, e.externalCalendarId),
        eq(boatExternalCalendars.syncEnabled, true)
      )
    )
    .innerJoin(boats, eq(boats.id, e.boatId))
    .leftJoin(regions, eq(regions.id, boats.regionId))
    .innerJoin(tripBoats, and(eq(tripBoats.boatId, e.boatId), isNull(tripBoats.removedAt)))
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .where(
      and(
        eq(e.boatId, boatId),
        inArray(trips.stage, [...OPEN_STAGES]),
        eq(trips.hiddenUntilPaid, false),
        gt(tripBoats.endsAt, now),
        sql`${e.startTime} < ${tripBoats.endsAt} + ${turnaround}`,
        sql`${tripBoats.startsAt} < ${e.endTime} + ${turnaround}`
      )
    )
    .orderBy(asc(e.startTime), asc(tripBoats.id), asc(e.id));
  if (rows.length === 0) return [];

  const flagged = await listFlaggedImportClashes(q, [...new Set(rows.map((r) => r.tripBoatId))]);
  const out: TripImportClash[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const key = `${r.tripBoatId}|${importClashKey(r)}`;
    // Recurring events share a uid but not a start; the same key twice is one clash.
    if (flagged.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push({
      boatId: r.boatId,
      uid: r.uid,
      summary: r.summary,
      startsAt: r.startsAt,
      endsAt: r.endsAt,
      tripBoatId: r.tripBoatId,
      tripId: r.tripId,
      tripRef: formatTripRef(r.tripNumber),
      boatName: r.boatName,
      timezone: r.timezone ?? BOAT_TIMEZONE_FALLBACK,
    });
  }
  return out;
}

/**
 * The clashes already flagged on these trip boats, as
 * "<tripBoatId>|<importClashKey>". Any trip.import_clash event on the trip
 * boat counts, whoever wrote it, by its data.uid and data.startsAt (an ISO
 * string, as JSON writes a Date): this module's flags, reserveIfPaid's, and
 * the clashes staff accepted (holdTripDates).
 */
export async function listFlaggedImportClashes(
  q: Queryable,
  tripBoatIds: string[]
): Promise<Set<string>> {
  if (tripBoatIds.length === 0) return new Set();
  const rows = await q
    .select({
      tripBoatId: events.tripBoatId,
      uid: sql<string | null>`${events.data} ->> 'uid'`,
      startsAt: sql<string | null>`${events.data} ->> 'startsAt'`,
    })
    .from(events)
    .where(and(eq(events.type, EVENT_TYPES.IMPORT_CLASH), inArray(events.tripBoatId, tripBoatIds)));
  const keys = new Set<string>();
  for (const r of rows) {
    const startsAt = r.startsAt ? new Date(r.startsAt) : null;
    if (!startsAt || Number.isNaN(startsAt.getTime())) continue;
    keys.add(`${r.tripBoatId}|${importClashKey({ uid: r.uid, startsAt })}`);
  }
  return keys;
}

export async function listExternalCalendars(
  q: Queryable,
  boatId: string
): Promise<
  {
    id: string;
    name: string;
    icalUrl: string;
    enabled: boolean;
    lastSyncedAt: Date | null;
    lastError: string | null;
  }[]
> {
  return q
    .select({
      id: boatExternalCalendars.id,
      name: boatExternalCalendars.name,
      icalUrl: boatExternalCalendars.icalUrl,
      enabled: boatExternalCalendars.syncEnabled,
      lastSyncedAt: boatExternalCalendars.lastSyncedAt,
      lastError: boatExternalCalendars.lastSyncError,
    })
    .from(boatExternalCalendars)
    .where(eq(boatExternalCalendars.boatId, boatId))
    .orderBy(asc(boatExternalCalendars.createdAt), asc(boatExternalCalendars.id));
}

// ---------------------------------------------------------------------------
// For the sync flows (not in the module contract)
// ---------------------------------------------------------------------------

/** One calendar, with the time zone its boat's all-day events are placed in. */
export async function getExternalCalendar(
  q: Queryable,
  calendarId: string
): Promise<{
  id: string;
  boatId: string;
  name: string;
  icalUrl: string;
  enabled: boolean;
  timezone: string;
} | null> {
  const [row] = await q
    .select({
      id: boatExternalCalendars.id,
      boatId: boatExternalCalendars.boatId,
      name: boatExternalCalendars.name,
      icalUrl: boatExternalCalendars.icalUrl,
      enabled: boatExternalCalendars.syncEnabled,
      timezone: regions.timezone,
    })
    .from(boatExternalCalendars)
    .innerJoin(boats, eq(boats.id, boatExternalCalendars.boatId))
    .leftJoin(regions, eq(regions.id, boats.regionId))
    .where(eq(boatExternalCalendars.id, calendarId))
    .limit(1);
  return row ? { ...row, timezone: row.timezone ?? BOAT_TIMEZONE_FALLBACK } : null;
}

/** Every calendar the hourly import pulls. */
export async function listEnabledCalendars(
  q: Queryable
): Promise<{ id: string; boatId: string }[]> {
  return q
    .select({ id: boatExternalCalendars.id, boatId: boatExternalCalendars.boatId })
    .from(boatExternalCalendars)
    .where(eq(boatExternalCalendars.syncEnabled, true))
    .orderBy(asc(boatExternalCalendars.boatId), asc(boatExternalCalendars.id));
}
