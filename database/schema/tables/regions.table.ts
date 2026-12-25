import { sql } from "drizzle-orm";
import { boolean, check, pgTable, smallint, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt } from "../columns";

/**
 * Where KOS charters. Staff add and edit them in Settings > Regions. A region is one area whose
 * boats could sail on the same trip, on one clock: a trip's boats are all in one region (rule 7.2).
 * The town is the boat's own location_label, not a region.
 */
export const regions = pgTable("region", {
  // A slug made once from the first name ("dominican-republic") and never changed: links, the
  // history and the phone app hold it. Renaming changes only the name.
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  // IANA. Trips are stored as moments and their figures are cut in this zone (due_on, sails_on), so
  // it can't change once the region has a boat or a trip (use-cases/save-region.ts).
  timezone: text("timezone").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: smallint("sort_order").notNull().default(0),
  // The first and last month boats go out (1 to 12; from 11 to 4 runs over New Year). Empty: all year.
  seasonFrom: smallint("season_from"),
  seasonTo: smallint("season_to"),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("region_name_idx").on(sql`lower(${t.name})`),
  check("region_id_slug", sql`${t.id} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
  check("region_name_set", sql`btrim(${t.name}) <> ''`),
  // Both or neither: a comparison with NULL passes a CHECK, so the count is what refuses one alone.
  check("region_season_months", sql`num_nonnulls(${t.seasonFrom}, ${t.seasonTo}) IN (0, 2)
    AND ${t.seasonFrom} BETWEEN 1 AND 12 AND ${t.seasonTo} BETWEEN 1 AND 12`),
]);
