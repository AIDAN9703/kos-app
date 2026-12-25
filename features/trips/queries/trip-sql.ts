import { sql, type SQL } from "drizzle-orm";
import { DEFAULT_TIMEZONE } from "@/shared/domain/local-time";

/**
 * SQL pieces the trip reads share. They only find rows, zones and dates: a
 * trip's money is worked out by shared/money, and reports add up what
 * trip_figures stored of it.
 */

/*
 * The fragments below name the outer table's columns in full ("trip"."id"):
 * drizzle writes a single-table query's selected columns without their table,
 * so a column interpolated inside a subquery would bind to the subquery's own
 * table instead.
 */

/*
 * Zones come from regions only: 0088 dropped boat.timezone (SCHEMA §5), and a
 * boat with no region can't be live (boat_live_requires_region).
 */

/**
 * The trip's time zone: its region's; else the region of its first boat that
 * has one; else New York. Every read that shows a trip's time uses it, never
 * the boat's zone, so a trip reads the same hour on every screen. Use it in a
 * query that selects from `trip` (not aliased).
 */
export const tripTimezoneSql: SQL<string> = sql<string>`coalesce(
  (select r.timezone from region r where r.id = "trip"."region_id"),
  (select br.timezone
     from trip_boat tb
     join boat b on b.id = tb.boat_id
     join region br on br.id = b.region_id
    where tb.trip_id = "trip"."id"
    order by (tb.removed_at is not null), tb.sort_order, tb.starts_at
    limit 1),
  ${DEFAULT_TIMEZONE})`;

/** A boat's own time zone, for its calendar, hours and insurance: its region's, else New York. Selects from `boat`. */
export const boatTimezoneSql: SQL<string> = sql<string>`coalesce(
  (select r.timezone from region r where r.id = "boat"."region_id"),
  ${DEFAULT_TIMEZONE})`;

/** Staff put the balance off (pay later): isOverdue's payLater. Use it in a query that reads `trip`. */
export const payLaterSql: SQL<boolean> = sql<boolean>`("trip"."pay_later_set_at" is not null)`;

/*
 * A trip's dates, as shared/domain/trip-dates works them out (tripSpan and
 * sailsAt): the schedule's two, then the reports' one.
 */

const asDate = (v: string | null) => (v === null ? null : new Date(v));

/** The first start among the boats still on the trip (null when none are). Selects from `trip`. */
export const firstStartSql: SQL<Date | null> = sql<Date | null>`(
  select min(tb.starts_at) from trip_boat tb
   where tb.trip_id = "trip"."id" and tb.removed_at is null)`.mapWith(asDate);

/** The last end among the boats still on the trip (null when none are). Selects from `trip`. */
export const lastEndSql: SQL<Date | null> = sql<Date | null>`(
  select max(tb.ends_at) from trip_boat tb
   where tb.trip_id = "trip"."id" and tb.removed_at is null)`.mapWith(asDate);

/**
 * When a report says the trip sails: the first start of the boats still on
 * it, else of any boat. Null only with no trip_boat row. Selects from `trip`.
 */
export const sailsAtSql: SQL<Date | null> = sql<Date | null>`(
  select coalesce(min(tb.starts_at) filter (where tb.removed_at is null), min(tb.starts_at))
    from trip_boat tb
   where tb.trip_id = "trip"."id")`.mapWith(asDate);

/**
 * isStaffDraft (domain/stages.ts) in SQL: a trip staff saved and haven't sent,
 * which its guest doesn't see yet. Use it in a query that reads `trip` (not
 * aliased).
 */
export const staffDraftSql: SQL<boolean> = sql<boolean>`(
  "trip"."stage" = 'REQUESTED' and "trip"."booked_via" = 'STAFF')`;

/** `%text%` for ILIKE, with the wildcards in it taken literally. */
export function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Each id once, in first-seen order. */
export function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

/**
 * When a late yes on this trip boat found the date taken (the newest
 * trip.owner_date_taken event), or null. ownerJob counts it only after the
 * boat's last ask. Use it in a query that selects from `trip_boat` (not aliased).
 */
export const ownerDateTakenAtSql: SQL<Date | null> = sql<Date | null>`(
  select max(e.created_at)
    from event e
   where e.trip_boat_id = "trip_boat"."id"
     and e.type = 'trip.owner_date_taken')`.mapWith((v: string | Date | null) =>
  v === null ? null : new Date(v)
);
