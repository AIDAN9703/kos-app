import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { COMMISSION_ROLES, COMMISSION_STATUSES } from "@/shared/domain/values";
import { cents, createdAt, oneOf, pk, ts, updatedAt } from "../columns";
import { brokers } from "./brokers.table";
import { trips } from "./trips.table";
import { users } from "./users.table";

/** What a broker earns on a trip, for bringing it or working it. The schema now; built later. */
export const commissions = pgTable("commission", {
  id: pk(),
  tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "restrict" }),
  brokerId: uuid("broker_id").notNull().references(() => brokers.id, { onDelete: "restrict" }),
  role: text("role", { enum: COMMISSION_ROLES }).notNull(),
  rateBps: integer("rate_bps"),                               // null = a fixed amount (spreadsheet history)
  amountCents: cents("amount_cents").notNull(),
  status: text("status", { enum: COMMISSION_STATUSES }).notNull().default("OWED"),
  paidAt: ts("paid_at"),
  reference: text("reference"),
  note: text("note"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  unique("commission_trip_broker_role_unique").on(t.tripId, t.brokerId, t.role),
  index("commission_broker_idx").on(t.brokerId),
  check("commission_role_valid", oneOf(t.role, COMMISSION_ROLES)),
  check("commission_status_valid", oneOf(t.status, COMMISSION_STATUSES)),
  check("commission_amount", sql`${t.amountCents} >= 0`),
  check("commission_rate", sql`${t.rateBps} IS NULL OR ${t.rateBps} BETWEEN 0 AND 10000`),
  check("commission_paid", sql`(${t.status} = 'PAID') = (${t.paidAt} IS NOT NULL)`),
]);
