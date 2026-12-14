import { and, eq, isNull, lte, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { companyEntries, companyRecurrings } from "@/database/schema";
import type { LocalDate } from "@/shared/domain/local-time";
import type { CompanyCategory, CompanyEntryKind } from "@/shared/domain/values";
import type { CompanyRecurringRow } from "./company-entries.reads";

/**
 * The SQL that writes company_entry and company_recurring. Nothing here takes a lock: an entry
 * is never edited (a mistake gets a void row, one at most by the unique voids_entry_id), and a
 * monthly amount is only ever ended, by a guarded UPDATE that a repeat finds already done.
 */

interface CompanyAmount {
  kind: CompanyEntryKind;
  category: CompanyCategory;
  label: string;
  createdByUserId: string;
}

export async function insertCompanyEntry(
  tx: Tx,
  r: CompanyAmount & { amountCents: number; occurredOn: LocalDate }
): Promise<{ id: string }> {
  const [row] = await tx.insert(companyEntries).values(r).returning({ id: companyEntries.id });
  return row;
}

/**
 * The void: the entry negated on the same day, pointing at it, so a sum nets it out. Null
 * when the entry isn't there, is itself a void, or already has one (a second click).
 */
export async function insertCompanyEntryVoid(
  tx: Tx,
  r: { entryId: string; reason: string; createdByUserId: string }
): Promise<{ id: string } | null> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    INSERT INTO ${companyEntries} (kind, category, label, amount_cents, occurred_on, voids_entry_id, void_reason, created_by_user_id)
    SELECT kind, category, label, -amount_cents, occurred_on, id, ${r.reason}, ${r.createdByUserId}::uuid
    FROM ${companyEntries} WHERE id = ${r.entryId}::uuid AND voids_entry_id IS NULL
    ON CONFLICT (voids_entry_id) DO NOTHING
    RETURNING id`);
  return rows[0] ?? null;
}

export async function insertCompanyRecurring(
  tx: Tx,
  r: CompanyAmount & { monthlyCents: number; startsOn: LocalDate }
): Promise<{ id: string }> {
  const [row] = await tx
    .insert(companyRecurrings)
    .values(r)
    .returning({ id: companyRecurrings.id });
  return row;
}

/**
 * Ends a monthly amount: it no longer counts from `endsOn` (the 1st of a month). Null when
 * it isn't there, has already ended, or starts after `endsOn`.
 */
export async function endCompanyRecurring(
  tx: Tx,
  id: string,
  endsOn: LocalDate
): Promise<CompanyRecurringRow | null> {
  const [row] = await tx
    .update(companyRecurrings)
    .set({ endsOn, updatedAt: sql`now()` })
    .where(
      and(
        eq(companyRecurrings.id, id),
        isNull(companyRecurrings.endsOn),
        lte(companyRecurrings.startsOn, endsOn)
      )
    )
    .returning();
  return row ?? null;
}
