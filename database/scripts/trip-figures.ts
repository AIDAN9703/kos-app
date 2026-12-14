#!/usr/bin/env tsx
/**
 * Works out trips' stored figures (trip_figures) where no running app does: the first fill,
 * the trial (crons never run there), a rehearsal, and prod at cut-over.
 *
 *   npm run db:figures                                    catch up: refresh every trip that is behind
 *   npm run db:figures -- --all                           every trip: repair what differs, name it
 *   npm run db:figures -- --check                         as --all, but every page is rolled back
 *   npm run db:figures -- --url-env <NAME>                another database (a test branch, a rehearsal)
 *   npm run db:figures -- --prod --confirm-prod=<host>    PROD_DATABASE_URL, from clean-branch
 *
 * It exits non-zero when a trip couldn't be worked out or is still behind at the end. --all
 * also when an unmarked trip differed (drift: something changed its money without lockTrip);
 * --check when anything differs or a trip was in use and not compared.
 *
 * Run it only once the build that writes these figures is live: an older build doesn't stamp
 * trips it changes, so a row filled before then could go wrong with no flag. If that happened,
 * --all after the build is live repairs it.
 *
 * It opens its own transactions, one per page of trips, on its own connection to the direct
 * host: tsx can't load the app's runner (server-only). Safe to repeat: a second run writes
 * nothing. It prints the host only, never the URL.
 */

import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { config } from "dotenv";
import { TransactionRollbackError } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";
import type { Tx } from "@/database/client";
import * as schema from "@/database/schema";
import {
  behindTripIds,
  figuresBehind,
  tripIdsAfter,
} from "@/features/money/queries/trip-figures.reads";
import {
  refreshNotes,
  refreshPages,
  type RefreshResult,
} from "@/features/money/queries/trip-figures.writes";

config({ path: ".env.local", quiet: true });

const NEON_DOMAIN = ".neon.tech";
const PROD_BRANCH = "clean-branch";

type Db = NodePgDatabase<typeof schema>;
type Mode = "catch up" | "all" | "check";

class Refusal extends Error {}

// ---------------------------------------------------------------------------------------
// Where it runs (as the migration runner)

/** The host without Neon's -pooler, lower case. */
function directHost(hostname: string): string {
  const [first, ...rest] = hostname.toLowerCase().replace(/\.$/, "").split(".");
  return [first.replace(/-pooler$/, ""), ...rest].join(".");
}

/** Neon routes by the endpoint id in the first label; any other host is compared whole. */
function sameEndpoint(a: string, b: string): boolean {
  const [hostA, hostB] = [directHost(a), directHost(b)];
  if (hostA.endsWith(NEON_DOMAIN) && hostB.endsWith(NEON_DOMAIN)) {
    return hostA.split(".")[0] === hostB.split(".")[0];
  }
  return hostA === hostB;
}

function requireUrl(name: string): URL {
  const value = process.env[name];
  if (!value) throw new Refusal(`${name} is not set.`);
  try {
    return new URL(value);
  } catch {
    throw new Refusal(`${name} is not a valid URL.`);
  }
}

function gitBranch(): string {
  return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" }).trim();
}

/**
 * Prod needs --prod, its host typed back and the release branch checked out, so its rows
 * are worked out by the rules prod runs. Any other variable naming the prod host is refused.
 */
function resolveTarget(o: { prod: boolean; urlEnv?: string; confirmProd?: string }): {
  label: string;
  url: URL;
} {
  const prod = process.env.PROD_DATABASE_URL ? requireUrl("PROD_DATABASE_URL") : null;
  if (o.prod) {
    if (o.urlEnv !== undefined)
      throw new Refusal("--prod runs on PROD_DATABASE_URL; --url-env is for other databases.");
    if (!prod) throw new Refusal("PROD_DATABASE_URL is not set.");
    if (o.confirmProd === undefined)
      throw new Refusal("Pass --confirm-prod=<prod host> to fill prod.");
    if (!sameEndpoint(o.confirmProd.trim(), prod.hostname)) {
      throw new Refusal("--confirm-prod doesn't match PROD_DATABASE_URL's host.");
    }
    const branch = gitBranch();
    if (branch !== PROD_BRANCH)
      throw new Refusal(`Prod is filled from ${PROD_BRANCH} only (this is ${branch}).`);
    return { label: "prod", url: prod };
  }
  const envName = o.urlEnv ?? "DATABASE_URL";
  const url = requireUrl(envName);
  if (prod && sameEndpoint(url.hostname, prod.hostname)) {
    throw new Refusal(`${envName} is the prod database. Prod runs with --prod only.`);
  }
  return { label: envName, url };
}

/** The direct host, with Neon's sslmode and channel_binding said in pg's terms. */
function poolConfig(url: URL): PoolConfig {
  const clean = new URL(url);
  clean.hostname = directHost(clean.hostname);
  const sslmode = clean.searchParams.get("sslmode");
  const channelBinding = clean.searchParams.get("channel_binding");
  clean.searchParams.delete("sslmode");
  clean.searchParams.delete("channel_binding");
  return {
    connectionString: clean.toString(),
    ssl: sslmode != null && sslmode !== "disable",
    enableChannelBinding: channelBinding === "require" || channelBinding === "prefer",
    max: 1,
  };
}

// ---------------------------------------------------------------------------------------

/** One transaction per page; a dry run rolls each back. */
function pageTransaction(db: Db, dryRun: boolean) {
  return async (work: (tx: Tx) => Promise<RefreshResult>): Promise<RefreshResult> => {
    let page!: RefreshResult;
    await db
      .transaction(async (tx) => {
        page = await work(tx);
        if (dryRun) tx.rollback();
      })
      .catch((error) => {
        if (!(error instanceof TransactionRollbackError)) throw error;
      });
    return page;
  };
}

async function run(db: Db, mode: Mode): Promise<boolean> {
  const { refreshed, changed, failed, skipped } =
    mode === "catch up"
      ? await refreshPages(db, behindTripIds, 100, pageTransaction(db, false))
      : await refreshPages(db, tripIdsAfter, 200, pageTransaction(db, mode === "check"));
  // Catching up writes behind trips by design; only --all and --check name each one.
  for (const note of await refreshNotes(db, mode === "catch up" ? [] : changed, failed)) {
    console.log(`  ${note}`);
  }

  const drifted = changed.filter((c) => c.wasCurrent).length;
  const left = await figuresBehind(db);
  const written = mode === "check" ? "would write" : "wrote";
  console.log(
    `Compared ${refreshed.length + failed.length} trips: ${written} ${changed.length} (${drifted} drift), ` +
      `${failed.length} couldn't be worked out, ${skipped} in use. Still behind: ${left}.`
  );
  const current =
    failed.length === 0 &&
    left === 0 &&
    (mode !== "check" || (changed.length === 0 && skipped === 0));
  if (!current) console.log("Not current.");
  else if (mode === "all" && drifted > 0)
    console.log("Now current. Drift means something changed money without lockTrip: find it.");
  else console.log("All current.");
  return current && (mode !== "all" || drifted === 0);
}

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      all: { type: "boolean", default: false },
      check: { type: "boolean", default: false },
      "url-env": { type: "string" },
      prod: { type: "boolean", default: false },
      "confirm-prod": { type: "string" },
    },
  });
  const mode: Mode = values.check ? "check" : values.all ? "all" : "catch up";
  const target = resolveTarget({
    prod: values.prod,
    urlEnv: values["url-env"],
    confirmProd: values["confirm-prod"],
  });
  console.log(`Trip figures, ${mode}, on ${directHost(target.url.hostname)} (${target.label})`);

  const pool = new Pool(poolConfig(target.url));
  try {
    if (!(await run(drizzle({ client: pool, schema }), mode))) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Refusal ? `Refused: ${error.message}` : error);
  process.exitCode = 1;
});
