import { eq, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { brokers } from "@/database/schema";
import { ConflictError, isUniqueViolation } from "@/shared/lib/errors";

/** A new broker. A user (or a Stripe account) can be one broker only: ConflictError. */
export async function insertBroker(
  tx: Tx,
  r: typeof brokers.$inferInsert
): Promise<{ id: string }> {
  try {
    const [row] = await tx.insert(brokers).values(r).returning({ id: brokers.id });
    return row;
  } catch (error) {
    if (isUniqueViolation(error, "broker_user_id_unique")) {
      throw new ConflictError("That person is already a broker.");
    }
    if (isUniqueViolation(error, "broker_stripe_account_id_unique")) {
      throw new ConflictError("That Stripe account belongs to another broker.");
    }
    throw error;
  }
}

/** A broker who left the pickers comes back (their role was granted again). */
export async function reactivateBroker(tx: Tx, id: string): Promise<void> {
  await tx
    .update(brokers)
    .set({ isActive: true, updatedAt: sql`now()` })
    .where(eq(brokers.id, id));
}

/**
 * Serializes "the broker row for this user" until COMMIT, so two grants of
 * the broker role at once make one row. An advisory lock, as the captain
 * checks use: there may be no broker row yet to lock.
 */
export async function lockBrokerForUser(tx: Tx, userId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`broker:user:${userId}`}))`);
}
