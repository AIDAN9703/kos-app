#!/usr/bin/env tsx
/**
 * After the rebuild: what only Stripe knows (SCHEMA §11, and step 8 of the cutover in §13).
 *
 *   npx tsx database/scripts/after-rebuild.ts                    test mode: DATABASE_URL, STRIPE_SECRET_KEY
 *   npx tsx database/scripts/after-rebuild.ts --url-env <NAME>   test mode on another database (a rehearsal)
 *   npx tsx database/scripts/after-rebuild.ts --live             live mode: PROD_DATABASE_URL, STRIPE_LIVE_SECRET_KEY
 *
 * 1. Disputes 0087 logged as dispute_legacy_id or dispute_payment_guessed are re-synced:
 *    a `legacy:` placeholder is found by its payment's intent, a guessed one by its id, and
 *    each takes Stripe's payment, amount, status, reason and evidence deadline.
 * 2. Stripe payments get stripe_charge_id, stripe_fee_cents, stripe_method_type and their
 *    method from the charge: Stripe-owned facts, the one allowed edit of a succeeded payment
 *    (ARCHITECTURE 4.10). One that kept only its Checkout session is found through it and
 *    gets its stripe_payment_intent_id too. A payment whose amount isn't what its charge
 *    took (a charge recorded twice, or a party row missing) is listed.
 * 3. PENDING payments are listed with their Checkout session's status. The expire-checkouts
 *    sweeper resolves them; nothing is changed here.
 * 4. Every trip's stored figures are marked behind (trip.figures_stale_at), even when a step
 *    above failed: steps 1 and 2 change money with raw SQL. `npm run db:figures` then works
 *    them out again.
 *
 * Safe to re-run: it only fills gaps and copies Stripe's current facts. Test keys never reach
 * the prod database and live keys never reach another one. Only hosts are printed.
 */

import { parseArgs } from "node:util";
import { config } from "dotenv";
import { Client, type ClientConfig } from "pg";
import Stripe from "stripe";

config({ path: ".env.local", quiet: true });

const STRIPE_API_VERSION = "2025-07-30.basil" as const;
const NEON_DOMAIN = ".neon.tech";
const LIVE_KEY = /^(sk|rk)_live_/;

class Refusal extends Error {}

type DisputeStatus = "OPEN" | "WON" | "LOST";
type PaymentMethod = "CARD" | "BANK_DEBIT" | "BNPL";

// ---------------------------------------------------------------------------------------
// Where it runs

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
function resolveTarget(live: boolean, urlEnv: string | undefined): { url: URL; key: string; label: string } {
  const prod = process.env.PROD_DATABASE_URL ? requireUrl("PROD_DATABASE_URL") : null;
  if (live) {
    if (urlEnv !== undefined) throw new Refusal("--live runs on PROD_DATABASE_URL; --url-env is for test mode.");
    if (!prod) throw new Refusal("PROD_DATABASE_URL is not set.");
    const key = requireKey("STRIPE_LIVE_SECRET_KEY");
    if (!LIVE_KEY.test(key)) throw new Refusal("STRIPE_LIVE_SECRET_KEY is not a live key.");
    return { url: prod, key, label: "live" };
  }
  const envName = urlEnv ?? "DATABASE_URL";
  const url = requireUrl(envName);
  if (prod && sameEndpoint(url.hostname, prod.hostname)) {
    throw new Refusal(`${envName} is the prod database. Prod runs with --live only.`);
  }
  const key = requireKey("STRIPE_SECRET_KEY");
  if (LIVE_KEY.test(key)) throw new Refusal("STRIPE_SECRET_KEY is a live key. Test mode needs a test key.");
  return { url, key, label: `test, ${envName}` };
}

/** The direct host, with Neon's sslmode and channel_binding said in pg's terms. */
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
  };
}

// ---------------------------------------------------------------------------------------
// Stripe's facts, in the new model's terms

/** ARCHITECTURE 4.7. A string, since this SDK's types don't list "prevented" yet. */
function disputeStatus(status: string): DisputeStatus {
  if (status === "lost") return "LOST";
  if (status === "won" || status === "warning_closed" || status === "prevented") return "WON";
  return "OPEN";
}

/** The method a charge says; null when it names one the app doesn't sort. */
function methodOf(type: string | undefined): PaymentMethod | null {
  if (type === "card" || type === "link") return "CARD";
  if (type === "us_bank_account") return "BANK_DEBIT";
  if (type === "affirm" || type === "klarna" || type === "afterpay_clearpay" || type === "zip") return "BNPL";
  return null;
}

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (value == null) return null;
  return typeof value === "string" ? value : value.id;
}

function isMissing(error: unknown): boolean {
  return error instanceof Stripe.errors.StripeInvalidRequestError && error.code === "resource_missing";
}

// ---------------------------------------------------------------------------------------
// 1. Disputes

type LoggedDispute = {
  id: string;
  stripe_dispute_id: string;
  payment_id: string;
  intent: string | null;
};

async function writeDispute(db: Client, row: LoggedDispute, dispute: Stripe.Dispute, paymentId: string) {
  const status = disputeStatus(dispute.status);
  const dueBy = dispute.evidence_details?.due_by;
  await db.query(
    `UPDATE dispute SET stripe_dispute_id = $2, payment_id = $3, amount_cents = $4, status = $5, reason = $6,
       evidence_due_at = $7, opened_at = $8,
       closed_at = CASE WHEN $5::text = 'OPEN' THEN NULL ELSE coalesce(closed_at, now()) END, updated_at = now()
     WHERE id = $1`,
    [row.id, dispute.id, paymentId, dispute.amount, status, dispute.reason, dueBy ? new Date(dueBy * 1000) : null,
      new Date(dispute.created * 1000)]
  );
  return status;
}

async function syncDisputes(db: Client, stripe: Stripe) {
  const { rows } = await db.query<LoggedDispute>(
    `SELECT DISTINCT d.id, d.stripe_dispute_id, d.payment_id, p.stripe_payment_intent_id AS intent
     FROM rebuild_log l JOIN dispute d ON d.id::text = l.ref_id JOIN payment p ON p.id = d.payment_id
     WHERE l.kind IN ('dispute_legacy_id', 'dispute_payment_guessed')
     ORDER BY d.stripe_dispute_id`
  );
  console.log(`\nDisputes to re-sync: ${rows.length}`);
  for (const row of rows) {
    try {
      if (row.stripe_dispute_id.startsWith("legacy:")) {
        if (!row.intent) {
          console.log(`  ${row.stripe_dispute_id}: its payment has no intent, so Stripe can't be asked. Left as it is.`);
          continue;
        }
        const { data } = await stripe.disputes.list({ payment_intent: row.intent, limit: 10 });
        const known = await db.query<{ stripe_dispute_id: string }>(
          "SELECT stripe_dispute_id FROM dispute WHERE stripe_dispute_id = ANY($1)",
          [data.map((d) => d.id)]
        );
        const fresh = data.filter((d) => !known.rows.some((k) => k.stripe_dispute_id === d.id));
        if (fresh.length !== 1) {
          console.log(`  ${row.stripe_dispute_id}: Stripe has ${data.length} dispute(s) on ${row.intent}, ${fresh.length} not on record. Left as it is.`);
          continue;
        }
        const status = await writeDispute(db, row, fresh[0], row.payment_id);
        console.log(`  ${row.stripe_dispute_id} → ${fresh[0].id} (${status})`);
      } else {
        const dispute = await stripe.disputes.retrieve(row.stripe_dispute_id);
        const intent = idOf(dispute.payment_intent);
        const payment = intent
          ? await db.query<{ id: string }>("SELECT id FROM payment WHERE stripe_payment_intent_id = $1", [intent])
          : null;
        const paymentId = payment?.rows[0]?.id ?? row.payment_id;
        if (!payment?.rows[0]) console.log(`  ${row.stripe_dispute_id}: no payment on record for ${intent ?? "its charge"}; payment kept.`);
        const status = await writeDispute(db, row, dispute, paymentId);
        console.log(`  ${row.stripe_dispute_id}: ${status}${paymentId === row.payment_id ? "" : `, moved to payment ${paymentId}`}`);
      }
    } catch (error) {
      if (!isMissing(error)) throw error;
      console.log(`  ${row.stripe_dispute_id}: not found in Stripe. Left as it is.`);
    }
  }
}

// ---------------------------------------------------------------------------------------
// 2. Payment facts

type StripePayment = {
  id: string;
  intent: string | null;
  session: string | null;
  method: string | null;
  amount_cents: string;
};

/** The payment's intent with its charge and fee, by the intent, else through its Checkout session. */
async function intentOf(stripe: Stripe, row: StripePayment): Promise<Stripe.PaymentIntent | null> {
  if (row.intent) {
    return stripe.paymentIntents.retrieve(row.intent, { expand: ["latest_charge.balance_transaction"] });
  }
  const session = await stripe.checkout.sessions.retrieve(row.session ?? "", {
    expand: ["payment_intent.latest_charge.balance_transaction"],
  });
  return typeof session.payment_intent === "object" ? session.payment_intent : null;
}

async function backfillPayments(db: Client, stripe: Stripe) {
  // Every Stripe payment, so a wrong amount is listed on every run, not only the first.
  const { rows } = await db.query<StripePayment>(
    `SELECT id, stripe_payment_intent_id AS intent, stripe_checkout_session_id AS session, method, amount_cents
     FROM payment
     WHERE (stripe_payment_intent_id IS NOT NULL OR stripe_checkout_session_id IS NOT NULL)
       AND state IN ('SUCCEEDED', 'PROCESSING')
     ORDER BY created_at`
  );
  console.log(`\nStripe payments: ${rows.length}`);
  let filled = 0;
  const wrongAmounts: string[] = [];
  for (const row of rows) {
    const asked = row.intent ?? row.session;
    let intent: Stripe.PaymentIntent | null;
    try {
      intent = await intentOf(stripe, row);
    } catch (error) {
      if (!isMissing(error)) throw error;
      console.log(`  ${row.id}: ${asked} not found in Stripe.`);
      continue;
    }
    const charge = typeof intent?.latest_charge === "object" ? intent.latest_charge : null;
    if (!intent || !charge) {
      console.log(`  ${row.id}: ${asked} has no charge yet.`);
      continue;
    }
    if (Number(row.amount_cents) !== charge.amount) {
      const refunded = charge.amount_refunded > 0 ? `, ${charge.amount_refunded} of it refunded` : "";
      wrongAmounts.push(`  ${row.id}: ${row.amount_cents} on record, ${charge.amount} charged on ${charge.id}${refunded}`);
    }
    if (!row.intent) {
      // stripe_payment_intent_id is unique: another payment holding it is a double recording.
      const holder = await db.query<{ id: string }>("SELECT id FROM payment WHERE stripe_payment_intent_id = $1", [intent.id]);
      if (holder.rows[0]) {
        console.log(`  ${row.id}: its session's ${intent.id} is already on payment ${holder.rows[0].id}. Left as it is.`);
        continue;
      }
    }
    const balance = typeof charge.balance_transaction === "object" ? charge.balance_transaction : null;
    const type = charge.payment_method_details?.type ?? null;
    const method = methodOf(type ?? undefined);
    const fee = balance?.fee ?? null;
    const updated = await db.query(
      `UPDATE payment SET stripe_payment_intent_id = coalesce(stripe_payment_intent_id, $2),
         stripe_charge_id = coalesce(stripe_charge_id, $3), stripe_fee_cents = coalesce(stripe_fee_cents, $4),
         stripe_method_type = coalesce($5, stripe_method_type), method = coalesce($6, method), updated_at = now()
       WHERE id = $1
         AND (stripe_payment_intent_id IS NULL OR stripe_charge_id IS NULL OR (stripe_fee_cents IS NULL AND $4::bigint IS NOT NULL)
           OR stripe_method_type IS DISTINCT FROM coalesce($5, stripe_method_type) OR method IS DISTINCT FROM coalesce($6, method))`,
      [row.id, intent.id, charge.id, fee, type, method]
    );
    if (!updated.rowCount) continue;
    filled += 1;
    const found = row.intent ? "" : `, ${intent.id} from its session`;
    const change = method && method !== row.method ? `, method ${row.method ?? "none"} → ${method}` : "";
    console.log(`  ${row.id}: ${charge.id}${found}, fee ${fee ?? "not settled"}, ${type ?? "unknown type"}${change}`);
  }
  console.log(`  Filled ${filled}.`);
  console.log(`\nStripe payments whose amount isn't what the charge took: ${wrongAmounts.length}`);
  for (const line of wrongAmounts) console.log(line);
}

// ---------------------------------------------------------------------------------------
// 3. Open checkouts

async function listPending(db: Client, stripe: Stripe) {
  const { rows } = await db.query<{ id: string; number: number; amount_cents: string; session: string | null; created_at: Date }>(
    `SELECT p.id, t.number, p.amount_cents, p.stripe_checkout_session_id AS session, p.created_at
     FROM payment p JOIN trip t ON t.id = p.trip_id
     WHERE p.state = 'PENDING' ORDER BY p.created_at`
  );
  console.log(`\nPENDING payments: ${rows.length}`);
  for (const row of rows) {
    let stripeStatus = "no session";
    if (row.session) {
      try {
        const session = await stripe.checkout.sessions.retrieve(row.session);
        stripeStatus = `${session.status ?? "unknown"}, ${session.payment_status}`;
      } catch (error) {
        if (!isMissing(error)) throw error;
        stripeStatus = "not found in Stripe";
      }
    }
    console.log(`  KOS-${row.number}  ${row.amount_cents} cents  created ${row.created_at.toISOString()}  ${row.session ?? ""}  ${stripeStatus}`);
  }
}

// ---------------------------------------------------------------------------------------

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: { live: { type: "boolean", default: false }, "url-env": { type: "string" } },
  });
  const target = resolveTarget(values.live, values["url-env"]);
  console.log(`After the rebuild (${target.label}) on ${directHost(target.url.hostname)}`);

  const stripe = new Stripe(target.key, { apiVersion: STRIPE_API_VERSION });
  const db = new Client(clientConfig(target.url));
  await db.connect();
  try {
    await syncDisputes(db, stripe);
    await backfillPayments(db, stripe);
    await listPending(db, stripe);
  } finally {
    // Step 4, also after a failure: steps 1 and 2 commit a statement at a time.
    await db.query("UPDATE trip SET figures_stale_at = now()").finally(() => db.end());
  }
}

main().catch((error) => {
  console.error(error instanceof Refusal ? `Refused: ${error.message}` : error);
  process.exitCode = 1;
});
