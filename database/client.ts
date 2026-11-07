import "server-only";

import { attachDatabasePool } from "@vercel/functions";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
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

function newPool(): Pool {
  const created = new Pool({
    ...poolConfig(config.databaseUrl),
    // Vercel's guidance for functions: let idle connections go quickly.
    idleTimeoutMillis: 5_000,
    // Scripts and builds can exit once nothing is running.
    allowExitOnIdle: true,
  });
  // An idle connection that drops (the compute restarting or scaling to zero) is
  // logged instead of crashing the server; the next query opens a fresh one.
  created.on("error", (error) => console.error("[db] idle connection lost", error));
  return created;
}

export const pool: Pool = globalForDb.kosDbPool ?? newPool();
// Dev reloads modules on every change: keep one pool instead of leaking one per reload.
if (process.env.NODE_ENV !== "production") globalForDb.kosDbPool = pool;
attachDatabasePool(pool);

/**
 * The database, with no transaction of its own. Reads take it (or a `tx`) as
 * `q: Queryable`. Writes take `tx: Tx` and run inside runUseCase or
 * inTransaction (shared/lib/use-case.ts), the only code that opens one.
 */
export const db: NodePgDatabase<typeof schema> = drizzle({ client: pool, schema });

export type Db = typeof db;

/**
 * An open transaction. It has `rollback()` and `Db` doesn't, so passing `db`
 * where a write wants a `Tx` doesn't compile.
 */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** What a read runs on: the database, or a transaction that's open. */
export type Queryable = Db | Tx;
