import { sql } from "drizzle-orm";
import { check, foreignKey, index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { BUSY_KINDS } from "@/shared/domain/values";
import { createdAt, oneOf, pk, ts, updatedAt } from "../columns";
import { boats } from "./boats.table";
import { tripBoats } from "./tripBoats.table";
import { users } from "./users.table";

/**
 * The one calendar the database guards: holds, trips and blocks. 0086 adds the
 * exclusion constraint busy_time_no_overlap (SCHEMA §4), which drizzle can't express
 * and drizzle-kit never touches.
 */
export const busyTimes = pgTable("busy_time", {
  id: pk(),
  boatId: uuid("boat_id").notNull().references(() => boats.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: BUSY_KINDS }).notNull(),
  tripBoatId: uuid("trip_boat_id").unique(),                  // one row per trip boat; its kind changes
  startsAt: ts("starts_at").notNull(),
  endsAt: ts("ends_at").notNull(),                            // the real end (shown)
  busyUntil: ts("busy_until").notNull(),                      // ends_at + the boat's turnaround (only the end is padded)
  expiresAt: ts("expires_at"),                                // holds only
  note: text("note"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  foreignKey({ name: "busy_time_trip_boat_fk", columns: [t.tripBoatId, t.boatId],
    foreignColumns: [tripBoats.id, tripBoats.boatId] }).onDelete("cascade").onUpdate("cascade"),  // a boat swap moves the row
  index("busy_time_boat_starts_idx").on(t.boatId, t.startsAt),
  index("busy_time_busy_until_idx").on(t.busyUntil),
  index("busy_time_expires_idx").on(t.expiresAt).where(sql`${t.expiresAt} IS NOT NULL`),
  check("busy_time_kind_valid", oneOf(t.kind, BUSY_KINDS)),
  check("busy_time_range", sql`${t.endsAt} > ${t.startsAt} AND ${t.busyUntil} >= ${t.endsAt}`),
  check("busy_time_trip_link", sql`(${t.kind} IN ('QUOTE_HOLD','CHECKOUT_HOLD','PAYMENT_CLEARING','TRIP')) = (${t.tripBoatId} IS NOT NULL)`),
  check("busy_time_expiry", sql`(${t.kind} IN ('QUOTE_HOLD','CHECKOUT_HOLD')) = (${t.expiresAt} IS NOT NULL)`),
  // EXCLUDE busy_time_no_overlap lives in 0086 (drizzle can't express it; drizzle-kit never touches it).
]);
