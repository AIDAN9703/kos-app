import { eq, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { accounts, users } from "@/database/schema";
import type { LoginMarks } from "@/features/users/sign-in-state";

/**
 * What a login's sign-ins have left on it (features/users/sign-in-state.ts),
 * its email and whether it's deactivated: everything the password emails and
 * the person page's "How they sign in" read. Better Auth's config
 * (shared/lib/auth/auth.ts) reads it too, so nothing here imports that.
 */

export interface LoginMarksRow extends LoginMarks {
  /** Its sign-in email, where a password email goes. */
  email: string;
  /** Deactivated (a Better Auth ban). */
  deactivated: boolean;
}

/**
 * The joined account rows' providers, oldest first; none for a login with no
 * account row. For a select from the user table left-joined to account and
 * grouped by the user (Settings > Workspace members reads every staff login this way).
 */
export const loginProvidersSql = sql<string[]>`coalesce(
  array_agg(${accounts.providerId} ORDER BY ${accounts.createdAt}, ${accounts.id})
    FILTER (WHERE ${accounts.id} IS NOT NULL),
  '{}'
)`;

/** This login's marks, in one query, or null when there's no such login. */
export async function loginMarksOf(q: Queryable, userId: string): Promise<LoginMarksRow | null> {
  const [row] = await q
    .select({
      email: users.email,
      providers: loginProvidersSql,
      emailVerified: users.emailVerified,
      phoneVerified: users.phoneVerified,
      firstSignedInAt: users.firstSignedInAt,
      banned: users.banned,
    })
    .from(users)
    .leftJoin(accounts, eq(accounts.userId, users.id))
    .where(eq(users.id, userId))
    .groupBy(users.id);
  if (!row) return null;
  return {
    email: row.email,
    providers: row.providers,
    emailVerified: row.emailVerified,
    phoneVerified: row.phoneVerified,
    firstSignedInAt: row.firstSignedInAt,
    deactivated: Boolean(row.banned),
  };
}
