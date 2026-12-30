import { and, eq, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { customers, users } from "@/database/schema";
import { AccessDenied } from "@/shared/lib/errors";
import type { CustomerRow, NewCustomer } from "../customer.types";
import { phoneDigitsMatch } from "./customers.reads";

/** Customer writes. Only the customers feature writes the `customer` table (ARCHITECTURE 1.4). */

export async function insertCustomer(tx: Tx, row: NewCustomer): Promise<CustomerRow> {
  const [created] = await tx.insert(customers).values(row).returning();
  return created;
}

/** SELECT … FOR UPDATE. AccessDenied (404) when there is no such customer. */
export async function lockCustomer(tx: Tx, id: string): Promise<CustomerRow> {
  const [row] = await tx.select().from(customers).where(eq(customers.id, id)).for("update");
  if (!row) throw new AccessDenied("That customer doesn't exist.", 404);
  return row;
}

/**
 * Deletes a guest record. Its own events go with it (event.customer_id
 * cascades); a trip or lead on it refuses (restrict), so the use case checks
 * its history first (guestHistory).
 */
export async function deleteCustomer(tx: Tx, id: string): Promise<void> {
  await tx.delete(customers).where(eq(customers.id, id));
}

/**
 * Serializes "find or create" for one email or phone, so two requests at once
 * can't both create the same customer. Held until the transaction ends.
 */
export async function lockContactKey(tx: Tx, key: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`customer:${key}`}))`);
}

/** The columns Resend holds a copy of: changing one queues the customer for the next sync. */
const RESEND_FIELDS = [
  "email",
  "name",
  "marketingConsentAt",
  "marketingConsentSource",
  "marketingUnsubscribedAt",
] as const satisfies readonly (keyof NewCustomer)[];

/**
 * Updates a customer and stamps updated_at. When the patch changes consent, the
 * email or the name, resend_synced_at goes back to null, so the marketing-sync
 * job pushes the change to Resend.
 */
export async function updateCustomer(
  tx: Tx,
  id: string,
  patch: Partial<NewCustomer>
): Promise<void> {
  const changes: SQL[] = [];
  for (const field of RESEND_FIELDS) {
    if (field in patch) {
      changes.push(sql`${customers[field]} IS DISTINCT FROM ${patch[field] ?? null}`);
    }
  }
  const resendSyncedAt =
    "resendSyncedAt" in patch || changes.length === 0
      ? undefined
      : sql`CASE WHEN ${sql.join(changes, sql` OR `)} THEN NULL ELSE ${customers.resendSyncedAt} END`;
  await tx
    .update(customers)
    .set({
      updatedAt: sql`now()`,
      ...patch,
      ...(resendSyncedAt ? { resendSyncedAt } : {}),
    })
    .where(eq(customers.id, id));
}

/**
 * Fills a login's blank name or phone from its customer record
 * (loginDetailsFromCustomer). The caller has checked they are blank.
 */
export async function fillLoginDetails(
  tx: Tx,
  userId: string,
  patch: Partial<
    Pick<
      typeof users.$inferInsert,
      "firstName" | "lastName" | "name" | "phoneNumber" | "phoneVerified"
    >
  >
): Promise<void> {
  await tx
    .update(users)
    .set({ ...patch, updatedAt: sql`now()` })
    .where(eq(users.id, userId));
}

/** No yes to offers by text. */
export const NO_OFFER_TEXTS = {
  marketingSmsConsentAt: null,
  marketingSmsConsentSource: null,
  marketingSmsConsentPhone: null,
} satisfies Partial<NewCustomer>;

/**
 * Sets (or, with null, clears) the SMS opt-out of every customer with these
 * phone digits whose opt-out actually changes. Returns their ids. A STOP also
 * takes back any yes to offers by text given for that number, even on a record
 * that has another number now: START brings back trip texts, never offers.
 */
export async function setSmsOptOutByPhone(
  tx: Tx,
  digits: string,
  at: Date | null
): Promise<string[]> {
  if (at !== null) {
    await tx
      .update(customers)
      .set({ ...NO_OFFER_TEXTS, updatedAt: sql`now()` })
      .where(phoneDigitsMatch(digits, customers.marketingSmsConsentPhone));
  }
  const rows = await tx
    .update(customers)
    .set({ smsOptedOutAt: at, updatedAt: sql`now()` })
    .where(
      and(
        phoneDigitsMatch(digits),
        at === null ? isNotNull(customers.smsOptedOutAt) : isNull(customers.smsOptedOutAt)
      )
    )
    .returning({ id: customers.id });
  return rows.map((r) => r.id);
}
