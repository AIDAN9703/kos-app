#!/usr/bin/env tsx
/**
 * The cutover, after MAINTENANCE=1 and before MAINTENANCE_WEBHOOKS=1 (SCHEMA §13; the
 * step numbers are APP-STATE 16's): nothing new can be paid on the old app, and what was
 * in flight has landed, before the rebuild runs.
 *
 *   npx tsx database/scripts/cutover-stripe.ts [--dry-run]           test mode: STRIPE_SECRET_KEY, DATABASE_URL
 *   npx tsx database/scripts/cutover-stripe.ts --live [--dry-run]    live mode: STRIPE_LIVE_SECRET_KEY, PROD_DATABASE_URL
 *
 * 1. Expires every open Checkout session.
 * 2. Deactivates every active Payment Link. A call that fails is reported and the rest go
 *    on; then both lists are read again, and anything still open stops the script with a
 *    non-zero exit. Running it again picks up what's left.
 * 3. Waits until stripe_event has had nothing new for 2 minutes, so the old code has
 *    fulfilled anything in flight, Instant Book sessions included. Then set
 *    MAINTENANCE_WEBHOOKS=1.
 *
 * Run it with MAINTENANCE=1 already set, so no new checkout starts behind it. --dry-run
 * lists what it would expire and deactivate and how long stripe_event has been quiet, and
 * changes nothing. Test keys never go with the prod database and live keys never go with
 * another one. Only hosts are printed.
 */

import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { config } from "dotenv";
import { Client, type ClientConfig } from "pg";
import Stripe from "stripe";

config({ path: ".env.local", quiet: true });

const STRIPE_API_VERSION = "2025-07-30.basil" as const;
const NEON_DOMAIN = ".neon.tech";
const LIVE_KEY = /^(sk|rk)_live_/;
const QUIET_SECONDS = 120;
const POLL_MS = 10_000;
const MAX_WAIT_MS = 30 * 60_000;

class Refusal extends Error {}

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

function requireKey(name: string): string {
  const key = process.env[name];
  if (!key) throw new Refusal(`${name} is not set.`);
  return key;
}

/** Live keys go with the prod database only, and test keys with any other. */
function resolveTarget(live: boolean): { url: URL; key: string; label: string } {
  const prod = process.env.PROD_DATABASE_URL ? requireUrl("PROD_DATABASE_URL") : null;
  if (live) {
    if (!prod) throw new Refusal("PROD_DATABASE_URL is not set.");
    const key = requireKey("STRIPE_LIVE_SECRET_KEY");
    if (!LIVE_KEY.test(key)) throw new Refusal("STRIPE_LIVE_SECRET_KEY is not a live key.");
    return { url: prod, key, label: "live" };
  }
  const url = requireUrl("DATABASE_URL");
  if (prod && sameEndpoint(url.hostname, prod.hostname)) {
    throw new Refusal("DATABASE_URL is the prod database. Prod runs with --live only.");
  }
  const key = requireKey("STRIPE_SECRET_KEY");
  if (LIVE_KEY.test(key)) throw new Refusal("STRIPE_SECRET_KEY is a live key. Test mode needs a test key.");
  return { url, key, label: "test" };
}

/** A session that can't write, on the direct host, with Neon's TLS settings said in pg's terms. */
function clientConfig(url: URL): ClientConfig {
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
    options: "-c default_transaction_read_only=on",
  };
}

// Each list is read in full before anything changes: expiring while paging would move the
// cursor under the list.
async function openSessions(stripe: Stripe): Promise<Stripe.Checkout.Session[]> {
  const open: Stripe.Checkout.Session[] = [];
  for await (const session of stripe.checkout.sessions.list({ status: "open", limit: 100 })) open.push(session);
  return open;
}

async function activeLinks(stripe: Stripe): Promise<Stripe.PaymentLink[]> {
  const active: Stripe.PaymentLink[] = [];
  for await (const link of stripe.paymentLinks.list({ active: true, limit: 100 })) active.push(link);
  return active;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// One call that fails doesn't stop the rest: a session that completes or expires after the
// list can't be expired, and every other one still must be. checkStillOpen says what's left.

async function expireOpenSessions(stripe: Stripe, dryRun: boolean) {
  const open = await openSessions(stripe);
  console.log(`\nOpen Checkout sessions: ${open.length}`);
  for (const session of open) {
    const what = `${session.id}  ${session.amount_total ?? 0} ${session.currency ?? ""}  ${session.customer_details?.email ?? ""}`;
    if (dryRun) {
      console.log(`  would expire ${what}`);
      continue;
    }
    try {
      await stripe.checkout.sessions.expire(session.id);
      console.log(`  expired ${what}`);
    } catch (error) {
      console.log(`  could not expire ${what}: ${messageOf(error)}`);
    }
  }
}

async function deactivatePaymentLinks(stripe: Stripe, dryRun: boolean) {
  const active = await activeLinks(stripe);
  console.log(`\nActive Payment Links: ${active.length}`);
  for (const link of active) {
    if (dryRun) {
      console.log(`  would deactivate ${link.id}  ${link.url}`);
      continue;
    }
    try {
      await stripe.paymentLinks.update(link.id, { active: false });
      console.log(`  deactivated ${link.id}`);
    } catch (error) {
      console.log(`  could not deactivate ${link.id}: ${messageOf(error)}`);
    }
  }
}

/** Lists again. Anything still open could take a payment the rebuild never sees, so it stops here. */
async function checkStillOpen(stripe: Stripe) {
  const [sessions, links] = await Promise.all([openSessions(stripe), activeLinks(stripe)]);
  console.log(`\nStill open: ${sessions.length} Checkout session(s), ${links.length} Payment Link(s)`);
  for (const session of sessions) console.log(`  session ${session.id}`);
  for (const link of links) console.log(`  link ${link.id}`);
  if (sessions.length + links.length > 0) {
    throw new Error("Some sessions or links are still open. Run this again; don't set MAINTENANCE_WEBHOOKS yet.");
  }
}

/** Seconds since the newest stripe_event row arrived; null when there is none. */
async function quietSeconds(db: Client): Promise<number | null> {
  const { rows } = await db.query<{ quiet: string | null }>(
    "SELECT extract(epoch FROM now() - max(received_at))::text AS quiet FROM stripe_event"
  );
  return rows[0].quiet == null ? null : Number(rows[0].quiet);
}

async function waitForQuiet(db: Client, dryRun: boolean) {
  console.log(`\nWaiting for ${QUIET_SECONDS} seconds with no new stripe_event row`);
  const started = Date.now();
  for (;;) {
    const quiet = await quietSeconds(db);
    const said = quiet == null ? "no events on record" : `last event ${Math.floor(quiet)} s ago`;
    if (quiet == null || quiet >= QUIET_SECONDS) {
      console.log(`  ${said}: quiet. Now set MAINTENANCE_WEBHOOKS=1.`);
      return;
    }
    if (dryRun) {
      console.log(`  ${said} (dry run: not waiting).`);
      return;
    }
    if (Date.now() - started > MAX_WAIT_MS) {
      throw new Error(`stripe_event hasn't been quiet for ${QUIET_SECONDS} s in ${MAX_WAIT_MS / 60_000} minutes. Is maintenance mode on?`);
    }
    console.log(`  ${said}`);
    await sleep(POLL_MS);
  }
}

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: { live: { type: "boolean", default: false }, "dry-run": { type: "boolean", default: false } },
  });
  const dryRun = values["dry-run"];
  const target = resolveTarget(values.live);
  console.log(`Cutover (${target.label}${dryRun ? ", dry run" : ""}); stripe_event on ${directHost(target.url.hostname)}`);

  const stripe = new Stripe(target.key, { apiVersion: STRIPE_API_VERSION });
  await expireOpenSessions(stripe, dryRun);
  await deactivatePaymentLinks(stripe, dryRun);
  if (!dryRun) await checkStillOpen(stripe);

  const db = new Client(clientConfig(target.url));
  await db.connect();
  try {
    await waitForQuiet(db, dryRun);
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Refusal ? `Refused: ${error.message}` : error);
  process.exitCode = 1;
});
