import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { ownerAccounts } from "@/database/schema";

/** A new owner account (never the house one). Returns its id. */
export async function insertOwnerAccount(
  tx: Tx,
  v: {
    name: string;
    kind: "INDIVIDUAL" | "BUSINESS";
    contactEmail: string | null;
    contactPhone: string | null;
    at: Date;
  }
): Promise<string> {
  const [row] = await tx
    .insert(ownerAccounts)
    .values({
      name: v.name,
      kind: v.kind,
      contactEmail: v.contactEmail,
      contactPhone: v.contactPhone,
      createdAt: v.at,
      updatedAt: v.at,
    })
    .returning({ id: ownerAccounts.id });
  return row.id;
}

/**
 * An owner's own STOP or START by text (PORTALS 10.1 row 40): sets or clears
 * sms_opted_out_at on every owner account whose contact phone has these
 * digits. Returns the ones that changed.
 */
export async function setOwnerSmsOptOutByPhone(
  tx: Tx,
  digits: string,
  at: Date | null
): Promise<{ id: string; name: string }[]> {
  const stored = sql`regexp_replace(coalesce(${ownerAccounts.contactPhone}, ''), '\\D', '', 'g')`;
  const variants = [digits];
  if (digits.length === 10) variants.push(`1${digits}`);
  if (digits.length === 11 && digits.startsWith("1")) variants.push(digits.slice(1));
  return tx
    .update(ownerAccounts)
    .set({ smsOptedOutAt: at, updatedAt: sql`now()` })
    .where(
      and(
        sql`${stored} IN (${sql.join(
          variants.map((v) => sql`${v}`),
          sql`, `
        )})`,
        at === null ? isNotNull(ownerAccounts.smsOptedOutAt) : isNull(ownerAccounts.smsOptedOutAt)
      )
    )
    .returning({ id: ownerAccounts.id, name: ownerAccounts.name });
}

/**
 * The owner agreed to texts (PORTALS 7.3: the answer page's "Text me future
 * requests", their Notifications setting, or staff after a call). Agreeing
 * again keeps the first date, and a STOP stays until the owner texts START
 * (the carrier blocks the number till then). True when it changed.
 */
export async function setOwnerSmsConsent(tx: Tx, ownerAccountId: string, at: Date): Promise<boolean> {
  const rows = await tx
    .update(ownerAccounts)
    .set({ smsConsentAt: at, updatedAt: sql`now()` })
    .where(and(eq(ownerAccounts.id, ownerAccountId), isNull(ownerAccounts.smsConsentAt)))
    .returning({ id: ownerAccounts.id });
  return rows.length > 0;
}

/**
 * Staff untick "Agreed to texts" on the owner face (PORTALS 7.3): asks go by
 * email only until it's ticked again. True when it changed.
 */
export async function clearOwnerSmsConsent(tx: Tx, ownerAccountId: string): Promise<boolean> {
  const rows = await tx
    .update(ownerAccounts)
    .set({ smsConsentAt: null, updatedAt: sql`now()` })
    .where(and(eq(ownerAccounts.id, ownerAccountId), isNotNull(ownerAccounts.smsConsentAt)))
    .returning({ id: ownerAccounts.id });
  return rows.length > 0;
}
