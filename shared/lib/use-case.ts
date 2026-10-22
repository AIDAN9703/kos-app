import "server-only";

import { sql } from "drizzle-orm";
import { db, type Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";

/** What a use case runs with: its transaction, who is asking, and the clock. */
export interface Ctx {
  readonly tx: Tx;
  readonly actor: Actor;
  readonly now: Date;
  /** Runs once, after COMMIT, in order. A failing effect is logged and never undoes the event. */
  after(effect: () => Promise<unknown>): void;
}

/** One business event, run inside `ctx.tx`. It never opens a transaction of its own. */
export type UseCase<I, O> = (ctx: Ctx, input: I) => Promise<O>;

type Effect = () => Promise<unknown>;

/** One business event = one transaction. */
export async function runUseCase<I, O>(
  uc: UseCase<I, O>,
  input: I,
  actor: Actor,
  opts: { now?: Date } = {}
): Promise<O> {
  const effects: Effect[] = [];
  const now = opts.now ?? new Date();
  const result = await db.transaction(async (tx) => {
    const out = await uc({ tx, actor, now, after: (e) => void effects.push(e) }, input);
    await tx.execute(sql`select 1`); // a swallowed query error fails here, not as a silent ROLLBACK at COMMIT
    return out;
  });
  for (const effect of effects) {
    try {
      await effect();
    } catch (error) {
      console.error("[after-commit]", error);
    }
  }
  return result;
}

/**
 * A step that may fail without failing the event: a savepoint. Its ctx shares
 * the effects queue. Effects it queued are kept only if it succeeds, since a
 * failure undoes its writes.
 */
export async function trySavepoint<T>(
  ctx: Ctx,
  work: (sp: Ctx) => Promise<T>
): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> {
  const effects: Effect[] = [];
  let value: T;
  try {
    value = await ctx.tx.transaction((sp) =>
      work({ ...ctx, tx: sp, after: (e) => void effects.push(e) })
    );
  } catch (error) {
    return { ok: false, error };
  }
  for (const effect of effects) ctx.after(effect);
  return { ok: true, value };
}

/** Infrastructure writes with no actor (message claims, job runs, Stripe event claims). */
export function inTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    const result = await work(tx);
    await tx.execute(sql`select 1`); // as in runUseCase
    return result;
  });
}
