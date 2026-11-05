import { sql } from "drizzle-orm";
import { boolean, check, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, pk, updatedAt } from "../columns";
import { users } from "./users.table";

/** Someone who brings or works trips for a commission (the commission table). */
export const brokers = pgTable("broker", {
  id: pk(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }).unique(),
  name: text("name").notNull(),
  email: text("email"),
  phone: text("phone"),
  isTeam: boolean("is_team").notNull().default(false),
  defaultCommissionBps: integer("default_commission_bps"),
  zelleContact: text("zelle_contact"),
  isActive: boolean("is_active").notNull().default(true),
  notes: text("notes"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("broker_commission_range", sql`${t.defaultCommissionBps} IS NULL OR ${t.defaultCommissionBps} BETWEEN 0 AND 10000`),
]);
