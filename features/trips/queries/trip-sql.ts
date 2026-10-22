import { sql, type SQL } from "drizzle-orm";

/**
 * SQL pieces the trip reads share. A trip's money is summed in TypeScript
 * (loadTripMoneyFacts and shared/money), never here: these only find rows and
 * zones.
 */

/** When neither a trip nor its boats know their zone (old rows only). The data migration's fallback too. */
export const DEFAULT_TIMEZONE = "America/New_York";

/*
 * The fragments below name the outer table's columns in full ("trip"."id"):
 * drizzle writes a single-table query's selected columns without their table,
 * so a column interpolated inside a subquery would bind to the subquery's own
 * table instead.
 */

/*
 * Zones come from regions only: 0088 drops boat.timezone (SCHEMA §5), and a
 * boat with no region can't be live (boat_live_requires_region).
 */

/**
 * The trip's time zone: its region's; else the region of its first boat that
 * has one; else New York. Use it in a query that selects from `trip` (not
 * aliased).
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

/** A boat's time zone: its region's, else New York. Selects from `boat`. */
export const boatTimezoneSql: SQL<string> = sql<string>`coalesce(
  (select r.timezone from region r where r.id = "boat"."region_id"),
  ${DEFAULT_TIMEZONE})`;

/** The first start among the boats still on the trip (null when none are). Selects from `trip`. */
export const firstStartSql: SQL<Date | null> = sql<Date | null>`(
  select min(tb.starts_at) from trip_boat tb
   where tb.trip_id = "trip"."id" and tb.removed_at is null)`.mapWith((v: string | null) =>
  v === null ? null : new Date(v)
);

/** A timestamp read by raw SQL (drizzle hands those back as strings). */
export function asDate(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value;
  return new Date(String(value));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ids from links and forms are checked first: Postgres refuses a malformed uuid with an error. */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}

/** `%text%` for ILIKE, with the wildcards in it taken literally. */
export function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Each id once, in first-seen order. */
export function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}
