import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { inArray, sql } from "drizzle-orm";
import { TransactionRollbackError } from "drizzle-orm/errors";
import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { accounts, sessions, users } from "@/database/schema";
import { loginMarksOf } from "@/features/auth/queries/login-marks.reads";
import { signInState, type SignInState } from "@/features/users/sign-in-state";
import { inTransaction } from "@/shared/lib/use-case";
import { newPhone, unique } from "./setup";

/**
 * 0096's backfill, the UPDATE in database/migrations/0096_first_signed_in.sql
 * as written, on one login for each mark the old rule counted: an account
 * row, a confirmed email, a confirmed phone, a session, and none. Each one
 * marked keeps how it reads once its sessions are gone; the one with no mark
 * stays "never"; a login already marked keeps its date; running it again
 * changes nothing. It runs only on these logins, in a transaction that's
 * rolled back, so nothing is left behind.
 */

const MIGRATION = new URL("../../database/migrations/0096_first_signed_in.sql", import.meta.url);

/** The backfill: the migration's statement after the new column. */
function backfillStatement(): string {
  const statements = readFileSync(MIGRATION, "utf8").split("--> statement-breakpoint");
  expect(statements).toHaveLength(2);
  const update = statements[1].trim().replace(/;$/, "");
  expect(update).toMatch(/^UPDATE "user" SET "first_signed_in_at" = /);
  return update;
}

const day = (iso: string) => new Date(`${iso}T12:00:00.000Z`);

type Fixture = "account" | "email" | "phone" | "session" | "none" | "marked";

interface After {
  at: Date | null;
  /** How it reads once its sessions are gone. */
  state: SignInState;
}

describe("0096's backfill", () => {
  it("marks every login the old rule counted as signed in, dated by its first session, else when it was made", async () => {
    const update = backfillStatement();
    const made = day("2025-01-10");
    const marked = day("2025-01-20");
    const ids = {} as Record<Fixture, string>;
    const after = {} as Record<Fixture, After>;
    const updated: (number | null)[] = [];

    const work = inTransaction(async (tx) => {
      const add = async (
        what: Fixture,
        o: { emailVerified?: boolean; phoneVerified?: boolean; firstSignedInAt?: Date } = {}
      ) => {
        const [row] = await tx
          .insert(users)
          .values({
            email: `${unique(`backfill-${what}`)}@kos.test`,
            name: "Backfill Login",
            emailVerified: o.emailVerified ?? false,
            phoneNumber: o.phoneVerified ? newPhone() : null,
            phoneVerified: o.phoneVerified ?? false,
            firstSignedInAt: o.firstSignedInAt ?? null,
            createdAt: made,
          })
          .returning({ id: users.id });
        ids[what] = row.id;
        return row.id;
      };
      const session = (userId: string, createdAt: Date) =>
        tx.insert(sessions).values({
          userId,
          token: randomUUID(),
          expiresAt: day("2025-12-31"),
          createdAt,
        });

      const google = await add("account");
      await tx
        .insert(accounts)
        .values({ userId: google, providerId: "google", accountId: unique("google") });
      await add("email", { emailVerified: true });
      await add("phone", { phoneVerified: true });
      const signedIn = await add("session");
      await session(signedIn, day("2025-03-01"));
      await session(signedIn, day("2025-02-01"));
      await add("none");
      const already = await add("marked", { emailVerified: true, firstSignedInAt: marked });
      await session(already, day("2025-01-15"));

      const only = sql`${sql.raw(update)} AND "user"."id" IN ${Object.values(ids)}`;
      updated.push((await tx.execute(only)).rowCount);
      // Safe to run again.
      updated.push((await tx.execute(only)).rowCount);

      await tx.delete(sessions).where(inArray(sessions.userId, Object.values(ids)));
      for (const what of Object.keys(ids) as Fixture[]) {
        const marks = await loginMarksOf(tx, ids[what]);
        after[what] = { at: marks!.firstSignedInAt, state: signInState(marks!) };
      }
      tx.rollback();
    });
    await expect(work).rejects.toThrow(TransactionRollbackError);

    expect(updated).toEqual([4, 0]);
    expect(after).toEqual({
      account: { at: made, state: "no-password" },
      email: { at: made, state: "no-password" },
      phone: { at: made, state: "no-password" },
      session: { at: day("2025-02-01"), state: "no-password" },
      none: { at: null, state: "never" },
      marked: { at: marked, state: "no-password" },
    });
    // Rolled back: none of these logins is left.
    expect(
      await db
        .select({ id: users.id })
        .from(users)
        .where(inArray(users.id, Object.values(ids)))
    ).toEqual([]);
  });
});
