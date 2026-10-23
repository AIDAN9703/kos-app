import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  boatExternalCalendarEvents,
  boatExternalCalendars,
  boats,
  busyTimes,
  regions,
  tripBoats,
  trips,
} from "@/database/schema";
import { busyWindow } from "@/features/availability/domain/busy-window";
import {
  addDays,
  atLocalMinutes,
  localDate,
  startOfLocalDay,
  type LocalDate,
} from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { BLOCK_KINDS, type BusyKind } from "@/shared/domain/values";
import { AccessDenied, InvalidFields, type SlotConflict } from "@/shared/lib/errors";

/**
 * Reads of the one calendar the database guards (busy_time). Every range is
 * half-open, [startsAt, busyUntil): a row that ends exactly when the next
 * starts doesn't clash with it.
 */

/** One busy_time row. busy_until = ends_at + the boat's turnaround, for every kind. */
export interface BusyRow {
  id: string;
  boatId: string;
  kind: BusyKind;
  tripBoatId: string | null;
  startsAt: Date;
  endsAt: Date;
  busyUntil: Date;
  expiresAt: Date | null;
  note: string | null;
  /**
   * A block made by someone in the boat's owner account (an owner or a
   * manager, a member now). The owner side may remove only these
   * (removeBlock). False for trip rows and for blocks the KOS team made.
   */
  createdByOwnerSide: boolean;
}

/**
 * Whether the row is a block its boat's owner account made. A subquery on the
 * row's own columns, so it works in a select and in a DELETE's RETURNING.
 * Written with table-qualified names: drizzle leaves a single-table select's
 * columns unqualified, which the subquery's own tables would capture.
 */
const CREATED_BY_OWNER_SIDE = sql<boolean>`("busy_time"."kind" in (${sql.join(
  BLOCK_KINDS.map((k) => sql`${k}`),
  sql`, `
)}) and exists (select 1 from "owner_account_member" "m" inner join "boat" "b" on "b"."owner_account_id" = "m"."owner_account_id" where "b"."id" = "busy_time"."boat_id" and "m"."user_id" = "busy_time"."created_by_user_id"))`;

/** The columns of a BusyRow, for selects and RETURNING. */
export const BUSY_ROW_FIELDS = {
  id: busyTimes.id,
  boatId: busyTimes.boatId,
  kind: busyTimes.kind,
  tripBoatId: busyTimes.tripBoatId,
  startsAt: busyTimes.startsAt,
  endsAt: busyTimes.endsAt,
  busyUntil: busyTimes.busyUntil,
  expiresAt: busyTimes.expiresAt,
  note: busyTimes.note,
  createdByOwnerSide: CREATED_BY_OWNER_SIDE,
};

/**
 * A boat with no region has no time zone of its own (0088 dropped boat.timezone).
 * Such a boat can't be live (boat_live_requires_region), so this only places
 * the all-day events and day statuses of a boat staff haven't set up yet.
 */
export const BOAT_TIMEZONE_FALLBACK = "America/New_York";

/**
 * Rows still holding time: blocks, trips, clearing payments, and holds that
 * haven't expired. `now` is ctx.now, or the database's now() for the reads
 * whose contract takes no clock.
 */
function live(now: Date | SQL): SQL | undefined {
  return or(isNull(busyTimes.expiresAt), gte(busyTimes.expiresAt, now));
}

/**
 * Every live row on these boats that overlaps the range, turnaround included.
 * A hold that ran out is left out, as in every read here, though the sweeper
 * may not have deleted it yet.
 */
export async function listBusy(
  q: Queryable,
  boatIds: string[],
  range: { from: Date; to: Date }
): Promise<BusyRow[]> {
  if (boatIds.length === 0) return [];
  return q
    .select(BUSY_ROW_FIELDS)
    .from(busyTimes)
    .where(
      and(
        inArray(busyTimes.boatId, boatIds),
        lt(busyTimes.startsAt, range.to),
        gt(busyTimes.busyUntil, range.from),
        live(sql`now()`)
      )
    )
    .orderBy(asc(busyTimes.boatId), asc(busyTimes.startsAt), asc(busyTimes.id));
}

/**
 * Live rows that overlap these windows (expired holds don't count), other than these trip boats'
 * own.
 */
export async function findBusyConflicts(
  q: Queryable,
  windows: { boatId: string; startsAt: Date; busyUntil: Date }[],
  exceptTripBoatIds: string[],
  now: Date
): Promise<SlotConflict[]> {
  if (windows.length === 0) return [];
  const overlaps = or(
    ...windows.map((w) =>
      and(
        eq(busyTimes.boatId, w.boatId),
        lt(busyTimes.startsAt, w.busyUntil),
        gt(busyTimes.busyUntil, w.startsAt)
      )
    )
  );
  const rows = await q
    .select({
      boatId: busyTimes.boatId,
      startsAt: busyTimes.startsAt,
      busyUntil: busyTimes.busyUntil,
      kind: busyTimes.kind,
      tripNumber: trips.number,
    })
    .from(busyTimes)
    .leftJoin(tripBoats, eq(tripBoats.id, busyTimes.tripBoatId))
    .leftJoin(trips, eq(trips.id, tripBoats.tripId))
    .where(
      and(
        overlaps,
        live(now),
        exceptTripBoatIds.length > 0
          ? or(isNull(busyTimes.tripBoatId), notInArray(busyTimes.tripBoatId, exceptTripBoatIds))
          : undefined
      )
    )
    .orderBy(asc(busyTimes.boatId), asc(busyTimes.startsAt));
  return rows.map((r) => ({
    boatId: r.boatId,
    startsAt: r.startsAt,
    busyUntil: r.busyUntil,
    kind: r.kind,
    tripRef: r.tripNumber == null ? null : formatTripRef(r.tripNumber),
  }));
}

/**
 * The trip's hold or busy kind, with its expiry. Its boats normally share one
 * kind; if they don't, the row that expires first speaks for the trip.
 */
export async function getTripHold(
  q: Queryable,
  tripId: string
): Promise<{ kind: BusyKind; expiresAt: Date | null } | null> {
  const [row] = await q
    .select({ kind: busyTimes.kind, expiresAt: busyTimes.expiresAt })
    .from(busyTimes)
    .innerJoin(tripBoats, eq(tripBoats.id, busyTimes.tripBoatId))
    .where(eq(tripBoats.tripId, tripId))
    .orderBy(sql`${busyTimes.expiresAt} ASC NULLS LAST`, asc(busyTimes.boatId))
    .limit(1);
  return row ?? null;
}

/**
 * For the public boat page: when the boat is taken, with no names, kinds or
 * notes. Live busy rows and imported events (whose end is padded by the
 * turnaround, as rule 10.1 asks), merged into plain windows.
 *
 * Operating hours aren't windows: a charter of a day or more runs through the
 * night, so the hours a boat is closed can't be busy time. They limit when a
 * trip may start and end instead. The page reads them from the boat
 * (getBoatCalendarFacts: operatingStartMinute, operatingEndMinute) and greys
 * out times outside them; checkBoatWindow refuses those (OUTSIDE_HOURS).
 */
export async function listBusyWindows(
  q: Queryable,
  boatId: string,
  range: { from: Date; to: Date },
  now: Date
): Promise<{ startsAt: Date; busyUntil: Date }[]> {
  const boat = await getBoatCalendarFacts(q, boatId);
  if (!boat) return [];
  const busy = await q
    .select({ startsAt: busyTimes.startsAt, busyUntil: busyTimes.busyUntil })
    .from(busyTimes)
    .where(
      and(
        eq(busyTimes.boatId, boatId),
        lt(busyTimes.startsAt, range.to),
        gt(busyTimes.busyUntil, range.from),
        live(now)
      )
    );
  const turnaroundMs = boat.turnaroundMinutes * 60_000;
  const imported = await q
    .select({
      startsAt: boatExternalCalendarEvents.startTime,
      endsAt: boatExternalCalendarEvents.endTime,
    })
    .from(boatExternalCalendarEvents)
    .innerJoin(
      boatExternalCalendars,
      and(
        eq(boatExternalCalendars.id, boatExternalCalendarEvents.externalCalendarId),
        eq(boatExternalCalendars.syncEnabled, true)
      )
    )
    .where(
      and(
        eq(boatExternalCalendarEvents.boatId, boatId),
        lt(boatExternalCalendarEvents.startTime, range.to),
        // end + turnaround > from
        gt(boatExternalCalendarEvents.endTime, new Date(range.from.getTime() - turnaroundMs))
      )
    );
  const importedWindows = imported
    .filter((e) => e.endsAt.getTime() > e.startsAt.getTime())
    .map((e) => busyWindow(e.startsAt, e.endsAt, boat.turnaroundMinutes));
  return mergeWindows([...busy, ...importedWindows]);
}

/** Sorted, with overlapping and touching windows joined. */
export function mergeWindows(
  windows: readonly { startsAt: Date; busyUntil: Date }[]
): { startsAt: Date; busyUntil: Date }[] {
  const sorted = [...windows].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const out: { startsAt: Date; busyUntil: Date }[] = [];
  for (const w of sorted) {
    const last = out[out.length - 1];
    if (last && w.startsAt.getTime() <= last.busyUntil.getTime()) {
      if (w.busyUntil.getTime() > last.busyUntil.getTime()) last.busyUntil = w.busyUntil;
    } else {
      out.push({ startsAt: w.startsAt, busyUntil: w.busyUntil });
    }
  }
  return out;
}

export type DayStatus = "available" | "partial" | "busy";

/**
 * How taken each day is. A day's bookable part is its operating hours (the
 * whole day when the boat has none), and today's starts now. Nothing taken
 * is "available", all of it "busy", anything between "partial". Today after
 * closing is "busy": nothing can start then.
 */
export function dayStatuses(i: {
  days: readonly LocalDate[];
  timezone: string;
  operatingStartMinute: number | null;
  operatingEndMinute: number | null;
  windows: readonly { startsAt: Date; busyUntil: Date }[];
  now: Date;
}): { date: LocalDate; status: DayStatus }[] {
  const merged = mergeWindows(i.windows);
  const hours =
    i.operatingStartMinute !== null && i.operatingEndMinute !== null
      ? { open: i.operatingStartMinute, close: i.operatingEndMinute }
      : { open: 0, close: 1440 };
  return i.days.map((date) => {
    const spanEnd = atLocalMinutes(date, hours.close, i.timezone).getTime();
    const spanStart = Math.max(
      atLocalMinutes(date, hours.open, i.timezone).getTime(),
      i.now.getTime()
    );
    if (spanStart >= spanEnd) return { date, status: "busy" };
    let cursor = spanStart;
    let touched = false;
    for (const w of merged) {
      if (w.busyUntil.getTime() <= cursor) continue;
      if (w.startsAt.getTime() >= spanEnd) break;
      touched = true;
      if (w.startsAt.getTime() > cursor) return { date, status: "partial" };
      cursor = w.busyUntil.getTime();
      if (cursor >= spanEnd) return { date, status: "busy" };
    }
    return { date, status: touched ? "partial" : "available" };
  });
}

/**
 * Each day of the month ("YYYY-MM") in the boat's time zone, from today on:
 * days already past can't be booked, so they're left out.
 */
export async function monthAvailability(
  q: Queryable,
  boatId: string,
  month: string,
  now: Date
): Promise<{ date: LocalDate; status: DayStatus }[]> {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  const monthNumber = match ? Number(match[2]) : 0;
  if (!match || monthNumber < 1 || monthNumber > 12) {
    throw new InvalidFields({ month: ["Use a month like 2026-07."] });
  }
  const boat = await getBoatCalendarFacts(q, boatId);
  if (!boat) throw new AccessDenied("That boat isn't there.", 404);

  const year = Number(match[1]);
  const first: LocalDate = `${month}-01`;
  const nextFirst: LocalDate =
    monthNumber === 12
      ? `${year + 1}-01-01`
      : `${year}-${String(monthNumber + 1).padStart(2, "0")}-01`;
  const today = localDate(now, boat.timezone);
  const startDay = first < today ? today : first;
  if (startDay >= nextFirst) return [];

  const days: LocalDate[] = [];
  for (let d = startDay; d < nextFirst; d = addDays(d, 1)) days.push(d);
  const windows = await listBusyWindows(
    q,
    boatId,
    {
      from: startOfLocalDay(startDay, boat.timezone),
      to: startOfLocalDay(nextFirst, boat.timezone),
    },
    now
  );
  return dayStatuses({
    days,
    timezone: boat.timezone,
    operatingStartMinute: boat.operatingStartMinute,
    operatingEndMinute: boat.operatingEndMinute,
    windows,
    now,
  });
}

/**
 * The export feed's rows: busy times only, shown as "Busy" (rule 10.5). By
 * boat, or every boat an owner account owns now. Live rows only. Imported
 * events are left out, so a feed never echoes a calendar back to where it
 * came from.
 *
 * `endsAt` is ends_at, the real end, as everywhere else; `busyUntil` is that
 * end plus the turnaround. buildBusyFeed exports busyUntil, so a platform
 * reading the feed keeps the turnaround free too (rule 10.1).
 */
export async function getFeedBusy(
  q: Queryable,
  f: { boatId?: string; ownerAccountId?: string; from: Date; to: Date }
): Promise<{ id: string; startsAt: Date; endsAt: Date; busyUntil: Date }[]> {
  if (!f.boatId && !f.ownerAccountId) return [];
  return q
    .select({
      id: busyTimes.id,
      startsAt: busyTimes.startsAt,
      endsAt: busyTimes.endsAt,
      busyUntil: busyTimes.busyUntil,
    })
    .from(busyTimes)
    .innerJoin(boats, eq(boats.id, busyTimes.boatId))
    .where(
      and(
        f.boatId ? eq(busyTimes.boatId, f.boatId) : undefined,
        f.ownerAccountId ? eq(boats.ownerAccountId, f.ownerAccountId) : undefined,
        lt(busyTimes.startsAt, f.to),
        gt(busyTimes.busyUntil, f.from),
        live(sql`now()`)
      )
    )
    .orderBy(asc(busyTimes.startsAt), asc(busyTimes.id));
}

// ---------------------------------------------------------------------------
// For the availability use cases (not in the module contract)
// ---------------------------------------------------------------------------

/** An active trip boat, its boat's facts, and its busy row if it has one. */
export interface TripBoatSlot {
  tripBoatId: string;
  tripId: string;
  boatId: string;
  boatName: string;
  timezone: string;
  startsAt: Date;
  endsAt: Date;
  turnaroundMinutes: number;
  busy: { id: string; kind: BusyKind; expiresAt: Date | null } | null;
}

/** A trip's active (not removed) trip boats, or one of them, in boat_id order (the write order). */
export async function listTripBoatSlots(
  q: Queryable,
  s: { tripId: string } | { tripBoatId: string }
): Promise<TripBoatSlot[]> {
  const rows = await q
    .select({
      tripBoatId: tripBoats.id,
      tripId: tripBoats.tripId,
      boatId: tripBoats.boatId,
      boatName: boats.name,
      timezone: regions.timezone,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
      turnaroundMinutes: boats.turnaroundMinutes,
      busyId: busyTimes.id,
      busyKind: busyTimes.kind,
      busyExpiresAt: busyTimes.expiresAt,
    })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .leftJoin(regions, eq(regions.id, boats.regionId))
    .leftJoin(busyTimes, eq(busyTimes.tripBoatId, tripBoats.id))
    .where(
      and(
        "tripId" in s ? eq(tripBoats.tripId, s.tripId) : eq(tripBoats.id, s.tripBoatId),
        isNull(tripBoats.removedAt)
      )
    )
    .orderBy(asc(tripBoats.boatId), asc(tripBoats.id));
  return rows.map((r) => ({
    tripBoatId: r.tripBoatId,
    tripId: r.tripId,
    boatId: r.boatId,
    boatName: r.boatName,
    timezone: r.timezone ?? BOAT_TIMEZONE_FALLBACK,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    turnaroundMinutes: r.turnaroundMinutes,
    busy:
      r.busyId !== null && r.busyKind !== null
        ? { id: r.busyId, kind: r.busyKind, expiresAt: r.busyExpiresAt }
        : null,
  }));
}

/** Every busy row of the trip's boats, removed ones included, in boat_id order. */
export async function listTripBusyRows(q: Queryable, tripId: string): Promise<BusyRow[]> {
  return q
    .select(BUSY_ROW_FIELDS)
    .from(busyTimes)
    .innerJoin(tripBoats, eq(tripBoats.id, busyTimes.tripBoatId))
    .where(eq(tripBoats.tripId, tripId))
    .orderBy(asc(busyTimes.boatId), asc(busyTimes.id));
}

/** What the calendar needs to know about a boat. */
export interface BoatCalendarFacts {
  boatId: string;
  name: string;
  ownerAccountId: string;
  turnaroundMinutes: number;
  timezone: string;
  operatingStartMinute: number | null;
  operatingEndMinute: number | null;
}

export async function getBoatCalendarFacts(
  q: Queryable,
  boatId: string
): Promise<BoatCalendarFacts | null> {
  const [row] = await q
    .select({
      boatId: boats.id,
      name: boats.name,
      ownerAccountId: boats.ownerAccountId,
      turnaroundMinutes: boats.turnaroundMinutes,
      timezone: regions.timezone,
      operatingStartMinute: boats.operatingStartMinute,
      operatingEndMinute: boats.operatingEndMinute,
    })
    .from(boats)
    .leftJoin(regions, eq(regions.id, boats.regionId))
    .where(eq(boats.id, boatId))
    .limit(1);
  return row ? { ...row, timezone: row.timezone ?? BOAT_TIMEZONE_FALLBACK } : null;
}

/**
 * A staff or owner block, with the account that owns its boat.
 * `createdByOwnerSide` (BusyRow): whoever made it is a member of that account now.
 */
export async function getBlock(
  q: Queryable,
  id: string
): Promise<
  | (BusyRow & {
      ownerAccountId: string;
      boatName: string;
      timezone: string;
      createdByUserId: string | null;
    })
  | null
> {
  const [row] = await q
    .select({
      ...BUSY_ROW_FIELDS,
      ownerAccountId: boats.ownerAccountId,
      boatName: boats.name,
      timezone: regions.timezone,
      createdByUserId: busyTimes.createdByUserId,
    })
    .from(busyTimes)
    .innerJoin(boats, eq(boats.id, busyTimes.boatId))
    .leftJoin(regions, eq(regions.id, boats.regionId))
    .where(and(eq(busyTimes.id, id), inArray(busyTimes.kind, [...BLOCK_KINDS])))
    .limit(1);
  return row ? { ...row, timezone: row.timezone ?? BOAT_TIMEZONE_FALLBACK } : null;
}
