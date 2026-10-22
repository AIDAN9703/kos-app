import { AsyncLocalStorage } from "node:async_hooks";
import { attachDatabasePool } from "@vercel/functions";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import config from "@/shared/lib/config";
import * as schema from "./schema";

/**
 * One connection pool per server instance (Vercel Fluid compute reuses an
 * instance across requests), so queries share open connections and
 * transactions work. Vercel closes idle connections before an instance
 * sleeps (attachDatabasePool; a no-op off Vercel). DATABASE_URL is Neon's
 * pooled string (PgBouncer, transaction mode), so nothing may rely on
 * session state: no SET, session advisory locks or temp tables outside a
 * transaction.
 */
const globalForDb = globalThis as unknown as { kosDbPool?: Pool };

/**
 * Neon's string asks for TLS with libpq's names (sslmode=require,
 * channel_binding=require), which pg warns it reads differently. Say it in
 * pg's terms instead: TLS with the certificate checked, and channel binding.
 */
function poolConfig(databaseUrl: string) {
  const url = new URL(databaseUrl);
  const sslmode = url.searchParams.get("sslmode");
  const channelBinding = url.searchParams.get("channel_binding");
  url.searchParams.delete("sslmode");
  url.searchParams.delete("channel_binding");
  return {
    connectionString: url.toString(),
    ssl: sslmode != null && sslmode !== "disable",
    enableChannelBinding: channelBinding === "require" || channelBinding === "prefer",
  };
}

const pool =
  globalForDb.kosDbPool ??
  new Pool({
    ...poolConfig(config.databaseUrl),
    // Vercel's guidance for functions: let idle connections go quickly.
    idleTimeoutMillis: 5_000,
    // Scripts and builds can exit once nothing is running.
    allowExitOnIdle: true,
  });
// Dev reloads modules on every change: keep one pool instead of leaking one per reload.
if (process.env.NODE_ENV !== "production") globalForDb.kosDbPool = pool;
attachDatabasePool(pool);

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
