import { pgTable, uuid, text, timestamp, index, foreignKey } from "drizzle-orm/pg-core";
import { boats } from "./boats.table";
import { boatExternalCalendars } from "./boatExternalCalendar.table";

/**
 * A single busy block imported from an external iCal feed. These are the
 * expanded occurrences (recurring events are flattened into individual rows
 * within the sync window). A clash with one refuses a guest flow and warns
 * staff (ARCHITECTURE 5.3).
 *
 * Rows are owned by their calendar: a re-sync deletes and re-inserts the full
 * set for that calendar, so no stale events linger.
 */
export const boatExternalCalendarEvents = pgTable(
  "boat_external_calendar_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Its foreign key is declared below, under the name Postgres stored.
    externalCalendarId: uuid("external_calendar_id").notNull(),
    // Denormalized for fast availability lookups by boat.
    boatId: uuid("boat_id")
      .notNull()
      .references(() => boats.id, { onDelete: "cascade" }),

    // Source iCal UID (not unique — recurring events share a UID across rows).
    uid: text("uid"),
    summary: text("summary"),

    startTime: timestamp("start_time", { mode: "date", withTimezone: true }).notNull(),
    endTime: timestamp("end_time", { mode: "date", withTimezone: true }).notNull(),

    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // The generated name is 78 characters and Postgres keeps the first 63, so the name is
    // spelled as stored. Otherwise push would drop the key and add it back.
    foreignKey({
      name: "boat_external_calendar_event_external_calendar_id_boat_external",
      columns: [table.externalCalendarId],
      foreignColumns: [boatExternalCalendars.id],
    }).onDelete("cascade"),
    index("boat_external_calendar_event_boat_time_idx").on(
      table.boatId,
      table.startTime,
      table.endTime
    ),
    index("boat_external_calendar_event_calendar_idx").on(table.externalCalendarId),
  ]
);
