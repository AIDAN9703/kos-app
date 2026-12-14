import { sql, type SQL } from "drizzle-orm";
import { check, date, index, pgTable, text, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import { COMPANY_CATEGORIES, COMPANY_ENTRY_KINDS, type CompanyCategory } from "@/shared/domain/values";
import { cents, createdAt, oneOf, pk } from "../columns";
import { users } from "./users.table";

/** CHECK: the category is one of its kind's. Shared with company_recurring. */
export const companyCategoryFits = (kind: AnyPgColumn, category: AnyPgColumn): SQL =>
  sql`(${kind} = 'INCOME' AND ${oneOf(category, COMPANY_CATEGORIES.INCOME)})
    OR (${kind} = 'EXPENSE' AND ${oneOf(category, COMPANY_CATEGORIES.EXPENSE)})`;

/**
 * Money not tied to a trip, one row per dated amount: other income (a management fee,
 * merchandise) or overhead (rent, software). Never edited or deleted: a mistake is voided by a
 * new negative row on the same day that points at it, so a sum needs no filter. Not a ledger:
 * the books are QuickBooks (rule 15.5).
 */
export const companyEntries = pgTable("company_entry", {
  id: pk(),
  kind: text("kind", { enum: COMPANY_ENTRY_KINDS }).notNull(),
  category: text("category").$type<CompanyCategory>().notNull(),
  label: text("label").notNull(),                              // what it was: "Dock office rent"
  amountCents: cents("amount_cents").notNull(),                // negative only on a void row
  occurredOn: date("occurred_on", { mode: "string" }).notNull(), // the day it counts on (team calendar)
  voidsEntryId: uuid("voids_entry_id").references((): AnyPgColumn => companyEntries.id, { onDelete: "restrict" }).unique(),
  voidReason: text("void_reason"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [
  index("company_entry_occurred_idx").on(t.occurredOn),
  check("company_entry_kind_valid", oneOf(t.kind, COMPANY_ENTRY_KINDS)),
  check("company_entry_category_valid", companyCategoryFits(t.kind, t.category)),
  check("company_entry_label", sql`length(btrim(${t.label})) BETWEEN 1 AND 120`),
  check("company_entry_amount_sign", sql`(${t.voidsEntryId} IS NULL AND ${t.amountCents} > 0 AND ${t.voidReason} IS NULL)
    OR (${t.voidsEntryId} IS NOT NULL AND ${t.amountCents} < 0 AND ${t.voidReason} IS NOT NULL)`),
]);
