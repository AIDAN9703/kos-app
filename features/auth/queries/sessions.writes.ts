import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { sessions, users } from "@/database/schema";

/**
 * Deletes up to `limit` sessions that expired before `before`, in one
 * statement (the subquery bounds it), keeping each person's newest one: the
 * Directory list's "Last activity" reads it. Returns how many went.
 */
export async function deleteSessionsExpiredBefore(
  tx: Tx,
  before: Date,
  limit: number
): Promise<number> {
  const old = tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        lt(sessions.expiresAt, before),
        sql`exists (select 1 from ${sessions} as newer where newer.user_id = ${sessions.userId} and (newer.updated_at, newer.id) > (${sessions.updatedAt}, ${sessions.id}))`
      )
    )
    .limit(limit);
  const deleted = await tx
    .delete(sessions)
    .where(inArray(sessions.id, old))
    .returning({ id: sessions.id });
  return deleted.length;
}

/**
 * Records a login's first sign-in, at `at`. Only the first one: a login
 * already marked is left as it is. Its updated_at stays too: the Directory
 * list's "Last activity" reads that, and the session shows the sign-in.
 */
export async function markFirstSignIn(tx: Tx, userId: string, at: Date): Promise<void> {
  await tx
    .update(users)
    .set({ firstSignedInAt: at })
    .where(and(eq(users.id, userId), isNull(users.firstSignedInAt)));
}
