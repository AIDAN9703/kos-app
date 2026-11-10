import { sql } from "drizzle-orm";
import { check, date, index, integer, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { COMMISSION_BASES, COMMISSION_PAID_VIAS, COMMISSION_ROLES, COMMISSION_STATUSES } from "@/shared/domain/values";
import { cents, createdAt, oneOf, pk, ts, updatedAt } from "../columns";
import { brokers } from "./brokers.table";
import { trips } from "./trips.table";
import { users } from "./users.table";

/**
 * What a broker earns on a trip assigned to them (PORTALS 10.1 rows 34–35).
 * Written when the trip is booked, with the broker's rate frozen on it and what it's a share
 * of; locked when the trip is Completed or Cancelled, with the day it's payable; paid by
 * Zelle (older team rows through payroll).
 */
export const commissions = pgTable("commission", {
  id: pk(),
  tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "restrict" }),
  brokerId: uuid("broker_id").notNull().references(() => brokers.id, { onDelete: "restrict" }),
  role: text("role", { enum: COMMISSION_ROLES }).notNull(),
  rateBps: integer("rate_bps"),                               // frozen at booking; null = a fixed amount (spreadsheet history)
  basis: text("basis", { enum: COMMISSION_BASES }).notNull().default("TRIP_PRICE"), // what the rate is a share of; rows before 0099 are KOS_KEEPS
  amountCents: cents("amount_cents").notNull(),               // the last worked-out amount; final once locked on a Completed trip
  status: text("status", { enum: COMMISSION_STATUSES }).notNull().default("OWED"),
  lockedAt: ts("locked_at"),                                  // the trip was Completed or Cancelled: no longer an estimate
  payableOn: date("payable_on", { mode: "string" }),          // region-local day it may be paid, set when locked
  paidAt: ts("paid_at"),
  paidVia: text("paid_via", { enum: COMMISSION_PAID_VIAS }),  // null on spreadsheet history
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
  check("commission_paid_via_valid", oneOf(t.paidVia, COMMISSION_PAID_VIAS)),
  check("commission_basis_valid", oneOf(t.basis, COMMISSION_BASES)),
  check("commission_amount", sql`${t.amountCents} >= 0`),
  check("commission_rate", sql`${t.rateBps} IS NULL OR ${t.rateBps} BETWEEN 0 AND 10000`),
  check("commission_paid", sql`(${t.status} = 'PAID') = (${t.paidAt} IS NOT NULL)`),
  check("commission_paid_locked", sql`${t.status} <> 'PAID' OR ${t.lockedAt} IS NOT NULL`),
  check("commission_via_paid", sql`${t.paidVia} IS NULL OR ${t.status} = 'PAID'`),
]);
