import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, pgTable, smallint, text, uniqueIndex, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import { LINE_KINDS } from "@/shared/domain/values";
import { cents, createdAt, oneOf, pk, updatedAt } from "../columns";
import { addOns } from "./addOns.table";
import { boatRates } from "./boatRates.table";
import { offers } from "./offers.table";
import { refunds } from "./refunds.table";
import { tripBoats } from "./tripBoats.table";
import { trips } from "./trips.table";
import { users } from "./users.table";

/** The price: one row per line the guest sees. A trip's total is the sum of its lines. */
export const tripLines = pgTable("trip_line", {
  id: pk(),
  tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  tripBoatId: uuid("trip_boat_id"),
  kind: text("kind", { enum: LINE_KINDS }).notNull(),
  label: text("label").notNull(),
  quantity: integer("quantity").notNull().default(1),
  unitCents: cents("unit_cents").notNull(),
  amountCents: cents("amount_cents").notNull(),
  addOnId: uuid("add_on_id").references(() => addOns.id, { onDelete: "set null" }),
  kosCostCents: cents("kos_cost_cents"),                      // what the add-on costs KOS (whole line)
  vendor: text("vendor"),
  rateId: uuid("rate_id").references(() => boatRates.id, { onDelete: "set null" }),
  refundId: uuid("refund_id").references((): AnyPgColumn => refunds.id, { onDelete: "cascade" }).unique(),
  offerId: uuid("offer_id").references(() => offers.id, { onDelete: "restrict" }),   // the code's own DISCOUNT line (trip.offer_id); null on a hand discount
  sortOrder: smallint("sort_order").notNull().default(0),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  foreignKey({ name: "trip_line_trip_boat_fk", columns: [t.tripBoatId, t.tripId],
    foreignColumns: [tripBoats.id, tripBoats.tripId] }).onDelete("cascade"),
  index("trip_line_trip_idx").on(t.tripId),
  uniqueIndex("trip_line_one_fee_idx").on(t.tripId).where(sql`${t.kind} = 'SERVICE_FEE'`),
  uniqueIndex("trip_line_one_cleaning_idx").on(t.tripBoatId).where(sql`${t.kind} = 'CLEANING'`),
  uniqueIndex("trip_line_one_offer_idx").on(t.tripId).where(sql`${t.offerId} IS NOT NULL`),
  check("trip_line_kind_valid", oneOf(t.kind, LINE_KINDS)),
  check("trip_line_amount", sql`${t.amountCents} = ${t.quantity} * ${t.unitCents}`),
  check("trip_line_quantity", sql`${t.quantity} > 0`),
  check("trip_line_sign", sql`CASE WHEN ${t.kind} IN ('DISCOUNT','REFUND_CREDIT') THEN ${t.amountCents} <= 0 ELSE ${t.amountCents} >= 0 END`),
  check("trip_line_boat_kinds", sql`${t.kind} NOT IN ('CHARTER','CLEANING') OR ${t.tripBoatId} IS NOT NULL`),
  check("trip_line_trip_kinds", sql`${t.kind} NOT IN ('SERVICE_FEE','DISCOUNT','REFUND_CREDIT') OR ${t.tripBoatId} IS NULL`),
  check("trip_line_refund", sql`(${t.kind} = 'REFUND_CREDIT') = (${t.refundId} IS NOT NULL)`),
  check("trip_line_offer_kind", sql`${t.offerId} IS NULL OR ${t.kind} = 'DISCOUNT'`),
  check("trip_line_cost", sql`coalesce(${t.kosCostCents}, 0) >= 0`),
]);
