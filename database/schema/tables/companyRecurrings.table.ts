import { sql } from "drizzle-orm";
import { check, date, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { COMPANY_ENTRY_KINDS, type CompanyCategory } from "@/shared/domain/values";
import { cents, createdAt, oneOf, pk, updatedAt } from "../columns";
import { companyCategoryFits } from "./companyEntries.table";
import { users } from "./users.table";

/**
 * An amount that repeats every month: a retainer coming in, or fixed overhead going out. It
 * counts once in each month from starts_on up to (not including) ends_on, and never in a month
 * that hasn't begun. Nothing is posted: reports multiply. The amount is never changed; a new
 * amount ends this row and starts another.
 */
export const companyRecurrings = pgTable("company_recurring", {
  id: pk(),
  kind: text("kind", { enum: COMPANY_ENTRY_KINDS }).notNull(),
  category: text("category").$type<CompanyCategory>().notNull(),
  label: text("label").notNull(),
  monthlyCents: cents("monthly_cents").notNull(),
  startsOn: date("starts_on", { mode: "string" }).notNull(),   // the 1st of its first month
  endsOn: date("ends_on", { mode: "string" }),                 // the 1st of the first month it no longer counts; = starts_on when it was added by mistake
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),                                      // moves once, when it ends
}, (t) => [
  check("company_recurring_kind_valid", oneOf(t.kind, COMPANY_ENTRY_KINDS)),
  check("company_recurring_category_valid", companyCategoryFits(t.kind, t.category)),
  check("company_recurring_label", sql`length(btrim(${t.label})) BETWEEN 1 AND 120`),
  check("company_recurring_amount", sql`${t.monthlyCents} > 0`),
  check("company_recurring_months", sql`extract(day from ${t.startsOn}) = 1
    AND (${t.endsOn} IS NULL OR (extract(day from ${t.endsOn}) = 1 AND ${t.endsOn} >= ${t.startsOn}))`),
]);
