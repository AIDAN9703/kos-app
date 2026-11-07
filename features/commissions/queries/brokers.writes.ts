import { and, eq, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { brokers } from "@/database/schema";
import { AccessDenied, ConflictError, isUniqueViolation } from "@/shared/lib/errors";
import { brokerColumns, type BrokerRecord } from "./brokers.reads";

/** A new broker. A user can be one broker only: ConflictError. */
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
    throw error;
  }
}

/** The broker's own details (a broker with no login), their rate, Zelle, notes, and whether it's active. */
export async function updateBroker(
  tx: Tx,
  id: string,
  patch: Partial<
    Pick<
      typeof brokers.$inferInsert,
      "name" | "email" | "phone" | "defaultCommissionBps" | "zelleContact" | "notes" | "isActive"
    >
  >
): Promise<boolean> {
  const rows = await tx
    .update(brokers)
    .set({ ...patch, updatedAt: sql`now()` })
    .where(eq(brokers.id, id))
    .returning({ id: brokers.id });
  return rows.length > 0;
}

/** A retired broker takes new clients and work again (their role was granted again); an active one is left alone. */
export async function reactivateBroker(tx: Tx, id: string): Promise<void> {
  await tx
    .update(brokers)
    .set({ isActive: true, updatedAt: sql`now()` })
    .where(and(eq(brokers.id, id), eq(brokers.isActive, false)));
}

/** The user's broker row takes no new clients or work (the broker role was taken away). Its commissions stay. */
export async function deactivateBrokerForUser(tx: Tx, userId: string): Promise<void> {
  await tx
    .update(brokers)
    .set({ isActive: false, updatedAt: sql`now()` })
    .where(and(eq(brokers.userId, userId), eq(brokers.isActive, true)));
}

/**
 * Serializes "the broker row for this user" until COMMIT, so two grants of
 * the broker role at once make one row. An advisory lock, as the captain
 * checks use: there may be no broker row yet to lock.
 */
export async function lockBrokerForUser(tx: Tx, userId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`broker:user:${userId}`}))`);
}

/** SELECT … FOR UPDATE on one broker record. AccessDenied (404) when there's none. */
export async function lockBroker(tx: Tx, id: string): Promise<BrokerRecord> {
  const [row] = await tx.select(brokerColumns).from(brokers).where(eq(brokers.id, id)).for("update");
  if (!row) throw new AccessDenied("That broker doesn't exist.", 404);
  return row;
}

/**
 * A login takes over a broker record that has none: linked, active again,
 * and named as the login, with the login's email, and its phone when it has
 * one (else the record's stays). Only while it still has no login and isn't
 * a team record (the WHERE), so it never moves a record from one login to
 * another. False when it didn't match.
 */
export async function linkBrokerToUser(
  tx: Tx,
  brokerId: string,
  userId: string,
  login: { name: string; email: string | null; phone: string | null }
): Promise<boolean> {
  const { phone, ...rest } = login;
  const rows = await tx
    .update(brokers)
    .set({ userId, isActive: true, ...rest, ...(phone ? { phone } : {}), updatedAt: sql`now()` })
    .where(and(eq(brokers.id, brokerId), isNull(brokers.userId), eq(brokers.isTeam, false)))
    .returning({ id: brokers.id });
  return rows.length > 0;
}

/** Deletes a broker record. Commissions and clients restrict it: check brokerHistory under lockBroker first. */
export async function removeBroker(tx: Tx, id: string): Promise<void> {
  await tx.delete(brokers).where(eq(brokers.id, id));
}
