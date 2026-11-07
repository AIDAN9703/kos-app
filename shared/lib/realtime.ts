import "server-only";

import { createRealtime } from "@neon/realtime/server";
import { drizzleAdapter } from "@neon/realtime-drizzle";
import config from "@/shared/lib/config";

/**
 * Neon Realtime (ARCHITECTURE 7.1): the browser subscribes to live queries
 * that a door seals for one person after its access check. Sealing encrypts
 * the query with NEON_REALTIME_SECRET locally, with no network call; a sealed
 * query lasts a minute, and the page renews it through a route that checks
 * the session again. Where the environment has no Realtime (another branch,
 * the tests) this is null: pages show what they read, and writes refresh them.
 */

function make(url: string, secret: string) {
  return {
    /** Where the browser subscribes. */
    url,
    server: createRealtime({
      secret,
      // The database the live queries run on: DATABASE_URL's.
      db: decodeURIComponent(new URL(config.databaseUrl).pathname.slice(1)),
      adapter: drizzleAdapter(),
      // Full database errors while developing only.
      debugMode: process.env.NODE_ENV === "development",
    }),
  };
}

export type Realtime = ReturnType<typeof make>;

let realtime: Realtime | null | undefined;

/** Made on first use: `next build` loads modules without the runtime secrets. */
export function getRealtime(): Realtime | null {
  if (realtime === undefined) {
    realtime =
      config.realtimeUrl && config.realtimeSecret
        ? make(config.realtimeUrl, config.realtimeSecret)
        : null;
  }
  return realtime;
}
