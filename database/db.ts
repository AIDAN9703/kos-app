import { AsyncLocalStorage } from "node:async_hooks";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { pool } from "./client";
import * as schema from "./schema";

/**
 * The old data layer's database: withTransaction, withSavepoint and the `db`
 * proxy, for old code only (wave 4 deletes this file). It shares the one
 * pool in ./client. New code imports `@/database/client` and runUseCase.
 */
const root = drizzle({ client: pool, schema });

type Database = typeof root;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

const openTransaction = new AsyncLocalStorage<{ tx: Transaction; open: boolean }>();

/**
 * Runs `work` as one transaction: every `db` query inside it, in any
 * service, lands together or not at all, and an error rolls it all back. A
 * call made while one is already open joins it. Keep Stripe calls, emails
 * and other outside work out of it (do them once it returns), and don't
 * swallow a query error inside it: Postgres refuses the rest of the
 * transaction after one.
 */
export async function withTransaction<T>(work: () => Promise<T>): Promise<T> {
  if (openTransaction.getStore()?.open) return work();
  return root.transaction(async (tx) => {
    const scope = { tx, open: true };
    try {
      const result = await openTransaction.run(scope, work);
      // A query error caught inside leaves Postgres refusing the rest, and
      // COMMIT would then quietly roll back: this fails loudly instead.
      await tx.execute(sql`select 1`);
      return result;
    } finally {
      // Anything still running from inside (a fire-and-forget email, say)
      // goes back to the pool instead of a finished transaction.
      scope.open = false;
    }
  });
}

/**
 * For a best-effort step that catches its own errors: inside a transaction
 * it runs in a savepoint, so a failure undoes only its own writes and the
 * rest of the transaction carries on. Outside one, it just runs.
 */
export async function withSavepoint<T>(work: () => Promise<T>): Promise<T> {
  const scope = openTransaction.getStore();
  if (!scope?.open) return work();
  // A savepoint is on the same connection, so `db` inside work runs in it.
  return scope.tx.transaction(() => work());
}

/** The database. Inside withTransaction, its queries run in that transaction. */
export const db: Database = new Proxy(root, {
  get(target, prop) {
    const scope = openTransaction.getStore();
    const source = scope?.open ? (scope.tx as unknown as Database) : target;
    const value = Reflect.get(source, prop, source);
    return typeof value === "function" ? value.bind(source) : value;
  },
});
