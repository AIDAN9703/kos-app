import { eq } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { users } from "@/database/schema";

/**
 * A login's own row, written inside a delete's transaction. Better Auth owns
 * the "user" table; deleting the row is what its removeUser does (no delete
 * hook here): the login's sessions and sign-in methods cascade with it.
 */

/**
 * SELECT … FOR UPDATE on the login. Anything that would point at it (a trip
 * assigned to them, a crew list, an event about them) takes a key-share
 * lock on this row as it writes, so it waits for the delete and then fails
 * on the missing row, and one already written is committed before the
 * history check reads it. False when there's no such login.
 */
export async function lockLogin(tx: Tx, userId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .for("update");
  return row !== undefined;
}

/** Deletes the login, checked under lockLogin first (loginHasNoRecords). */
export async function deleteLoginRow(tx: Tx, userId: string): Promise<void> {
  await tx.delete(users).where(eq(users.id, userId));
}
