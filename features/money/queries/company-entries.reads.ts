import { and, asc, desc, eq, gte, isNull, lt, ne, notExists, sql, type SQL } from "drizzle-orm";
import { alias, type PgColumn } from "drizzle-orm/pg-core";
import type { Queryable } from "@/database/client";
import { companyEntries, companyRecurrings, users } from "@/database/schema";
import type { Period } from "@/shared/domain/period";
import type { CompanyLine } from "@/shared/money";

/**
 * Other income and overhead as they stand (company_entry, company_recurring). Not
 * access-checked: the door decides who may see it.
 */

export type CompanyEntryRow = typeof companyEntries.$inferSelect;
export type CompanyEntryListRow = CompanyEntryRow & { createdByName: string | null };
export type CompanyRecurringRow = typeof companyRecurrings.$inferSelect;
export type CompanyRecurringListRow = CompanyRecurringRow & { createdByName: string | null };

/** The day is in the period (half-open; an end left out is unbounded). */
function inPeriod(day: PgColumn, period: Period): SQL | undefined {
  return and(
    period.from ? gte(day, period.from) : undefined,
    period.before ? lt(day, period.before) : undefined
  );
}

/** Dated amounts summed by kind and category. A void nets out its entry, so nothing is filtered. */
export async function companyEntrySums(q: Queryable, period: Period): Promise<CompanyLine[]> {
  const cents = sql<number>`sum(${companyEntries.amountCents})`.mapWith(Number);
  return q
    .select({ kind: companyEntries.kind, category: companyEntries.category, cents })
    .from(companyEntries)
    .where(inPeriod(companyEntries.occurredOn, period))
    .groupBy(companyEntries.kind, companyEntries.category)
    .having(ne(cents, 0));
}

/** Every monthly amount, ended ones too, with who entered each: the table holds tens of rows. */
export async function listCompanyRecurrings(q: Queryable): Promise<CompanyRecurringListRow[]> {
  const rows = await q
    .select({ recurring: companyRecurrings, createdByName: users.name })
    .from(companyRecurrings)
    .leftJoin(users, eq(users.id, companyRecurrings.createdByUserId))
    .orderBy(
      asc(companyRecurrings.startsOn),
      asc(companyRecurrings.createdAt),
      asc(companyRecurrings.id)
    );
  return rows.map((r) => ({ ...r.recurring, createdByName: r.createdByName }));
}

const voids = alias(companyEntries, "v");

/** The period's entries, newest first, with who entered each. A voided entry and its void are left out. */
export async function listCompanyEntries(
  q: Queryable,
  period: Period
): Promise<CompanyEntryListRow[]> {
  const voided = q
    .select({ one: sql`1` })
    .from(voids)
    .where(eq(voids.voidsEntryId, companyEntries.id));
  const rows = await q
    .select({ entry: companyEntries, createdByName: users.name })
    .from(companyEntries)
    .leftJoin(users, eq(users.id, companyEntries.createdByUserId))
    .where(
      and(
        isNull(companyEntries.voidsEntryId),
        notExists(voided),
        inPeriod(companyEntries.occurredOn, period)
      )
    )
    .orderBy(
      desc(companyEntries.occurredOn),
      desc(companyEntries.createdAt),
      asc(companyEntries.id)
    );
  return rows.map((r) => ({ ...r.entry, createdByName: r.createdByName }));
}

/** One entry, a void row too. */
export async function getCompanyEntry(q: Queryable, id: string): Promise<CompanyEntryRow | null> {
  const [row] = await q.select().from(companyEntries).where(eq(companyEntries.id, id));
  return row ?? null;
}

/** One monthly amount. */
export async function getCompanyRecurring(
  q: Queryable,
  id: string
): Promise<CompanyRecurringRow | null> {
  const [row] = await q.select().from(companyRecurrings).where(eq(companyRecurrings.id, id));
  return row ?? null;
}
