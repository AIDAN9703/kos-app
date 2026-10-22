import { sql } from "drizzle-orm";
import { check, foreignKey, index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { TRIP_COST_KINDS } from "@/shared/domain/values";
import { cents, createdAt, oneOf, pk, updatedAt } from "../columns";
import { tripBoats } from "./tripBoats.table";
import { trips } from "./trips.table";
import { users } from "./users.table";

/** KOS's other costs on a trip: fuel, dockage, extra crew, other. */
export const tripCosts = pgTable("trip_cost", {
  id: pk(),
  tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  tripBoatId: uuid("trip_boat_id"),
  kind: text("kind", { enum: TRIP_COST_KINDS }).notNull(),
  label: text("label"),
  vendor: text("vendor"),
  amountCents: cents("amount_cents").notNull(),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  foreignKey({ name: "trip_cost_trip_boat_fk", columns: [t.tripBoatId, t.tripId],
    foreignColumns: [tripBoats.id, tripBoats.tripId] }).onDelete("cascade"),
  index("trip_cost_trip_idx").on(t.tripId),
  check("trip_cost_kind_valid", oneOf(t.kind, TRIP_COST_KINDS)),
  check("trip_cost_amount", sql`${t.amountCents} >= 0`),
]);
