import { inArray, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { customers } from "@/database/schema";
import type { CustomerRow, NewCustomer } from "../customer.types";

/**
 * Writes for a whole batch of mailing-list people at once (Marketing >
 * Mailing list > Add contacts), so a list of 5,000 goes in without a query per
 * person. Emails are already normalized.
 */

/**
 * lockContactKey for many emails at once, the same locks findOrCreateCustomer
 * takes, so a booking at the same moment can't create one of them twice.
 * Always in the same order, so two lists that share people can't block each
 * other. Held until the transaction ends.
 */
export async function lockEmails(tx: Tx, emails: readonly string[]): Promise<void> {
  if (emails.length === 0) return;
  const keys = [...emails].sort().map((email) => `customer:email:${email}`);
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(k)) from unnest(${sql.param(keys)}::text[]) as k`
  );
}

/** Adds the people KOS doesn't have yet and returns them. Anyone it has, by email, is left as they are. */
export async function insertNewByEmail(
  tx: Tx,
  rows: (NewCustomer & { email: string })[]
): Promise<{ id: string; email: string }[]> {
  if (rows.length === 0) return [];
  return tx
    .insert(customers)
    .values(rows)
    .onConflictDoNothing({ target: customers.email })
    .returning({ id: customers.id, email: sql<string>`${customers.email}` });
}

/** The customers with these emails, for update. */
export async function lockCustomersByEmail(
  tx: Tx,
  emails: readonly string[]
): Promise<Pick<CustomerRow, "id" | "email" | "marketingConsentAt" | "marketingUnsubscribedAt">[]> {
  if (emails.length === 0) return [];
  return tx
    .select({
      id: customers.id,
      email: customers.email,
      marketingConsentAt: customers.marketingConsentAt,
      marketingUnsubscribedAt: customers.marketingUnsubscribedAt,
    })
    .from(customers)
    .where(inArray(customers.email, [...emails]))
    .orderBy(customers.id)
    .for("update");
}
