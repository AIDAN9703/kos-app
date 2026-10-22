import { sql } from "drizzle-orm";
import { boolean, check, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { BROKER_PAYOUT_METHODS } from "@/shared/domain/values";
import { createdAt, oneOf, pk, updatedAt } from "../columns";
import { users } from "./users.table";

/** Someone who brings or works trips for a commission. The schema now; commissions are built later. */
export const brokers = pgTable("broker", {
  id: pk(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }).unique(),
  name: text("name").notNull(),
  email: text("email"),
  phone: text("phone"),
  isTeam: boolean("is_team").notNull().default(false),
  defaultCommissionBps: integer("default_commission_bps"),
  payoutMethod: text("payout_method", { enum: BROKER_PAYOUT_METHODS }),
  zelleContact: text("zelle_contact"),
  stripeAccountId: text("stripe_account_id").unique(),
  isActive: boolean("is_active").notNull().default(true),
  notes: text("notes"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("broker_payout_method_valid", oneOf(t.payoutMethod, BROKER_PAYOUT_METHODS)),
  check("broker_commission_range", sql`${t.defaultCommissionBps} IS NULL OR ${t.defaultCommissionBps} BETWEEN 0 AND 10000`),
]);
