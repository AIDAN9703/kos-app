#!/usr/bin/env tsx
/**
 * After the rebuild: what only Stripe knows (SCHEMA §11; at the cutover it runs at 0087,
 * before 0088, SCHEMA §13).
 *
 *   npx tsx database/scripts/after-rebuild.ts                    test mode: DATABASE_URL, STRIPE_SECRET_KEY
 *   npx tsx database/scripts/after-rebuild.ts --url-env <NAME>   test mode on another database (a rehearsal)
 *   npx tsx database/scripts/after-rebuild.ts --live --confirm-prod=<prod host>
 *                                                                live mode: PROD_DATABASE_URL, STRIPE_LIVE_SECRET_KEY,
 *                                                                from clean-branch
 *   npx tsx database/scripts/after-rebuild.ts --url-env <NAME> --no-stripe
 *                                                                a rehearsal: every query runs, Stripe is never asked
 *
 * 1. Disputes 0087 logged as dispute_legacy_id or dispute_payment_guessed are re-synced:
 *    a `legacy:` placeholder is found by its payment's intent, a guessed one by its id, and
 *    each takes Stripe's payment, amount, status, reason and evidence deadline. The list
 *    comes from rebuild_log, which 0088 drops: after that the script says the log is gone,
 *    re-syncs only the `legacy:` placeholders still on record, and counts the rest.
 * 2. Stripe payments get stripe_charge_id, stripe_fee_cents, stripe_method_type and their
 *    method from the charge: Stripe-owned facts, the one allowed edit of a succeeded payment
 *    (ARCHITECTURE 4.10). One that kept only its Checkout session is found through it and
 *    gets its stripe_payment_intent_id too. A payment whose amount isn't what its charge
 *    took (a charge recorded twice, or a party row missing) is listed.
 * 3. PENDING payments are listed with their Checkout session's status. The expire-checkouts
 *    sweeper resolves them; nothing is changed here.
 * 4. Every trip's stored figures are marked behind (trip.figures_stale_at), even when a step
 *    above failed: steps 1 and 2 change money with raw SQL. `npm run db:figures` then works
 *    them out again. Before 0105 the column isn't there, so the step is skipped and says
 *    so: 0105's column default marks every trip behind when it lands.
 *
 * The cutover runs it at 0087, before 0088 drops the log (SCHEMA §13). It reads which of
 * the two the database has and exits 0 on either side; it refuses one the rebuild hasn't
 * reached.
 *
 * --no-stripe needs no key and makes no Stripe call: it reads the same rows, counts the
 * ones it would have asked Stripe about and writes nothing at all: no dispute, no payment,
 * and no stamp on the trips either (step 4 is skipped and says so, at any migration). It
 * proves the queries run where the database stands (the rehearsal runs it at 0087), not
 * that Stripe's answers fit, and not that the writes go through. It is refused with --live.
 *
 * --live writes to prod, so it needs what every prod-writing script here needs: the prod
 * host typed back with --confirm-prod, and clean-branch checked out. Without --live the
 * prod host is refused, and so is a run with PROD_DATABASE_URL unset, since the prod host
 * can't be ruled out then (target.rules.ts).
 *
 * Safe to re-run: it only fills gaps and copies Stripe's current facts. Test keys never reach
 * the prod database and live keys never reach another one. Only hosts are printed.
 */

import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { config } from "dotenv";
import { Client, type ClientConfig } from "pg";
import Stripe from "stripe";
import {
  Refusal,
  disputeStatus,
  idOf,
  methodOf,
  planFor,
  resolveTarget,
  type Plan,
  type SchemaFacts,
} from "./after-rebuild.rules";
import { directHost } from "./target.rules";

config({ path: ".env.local", quiet: true });

const STRIPE_API_VERSION = "2025-07-30.basil" as const;

// ---------------------------------------------------------------------------------------
// Where it runs (after-rebuild.rules.ts decides; this reads the branch and opens the client)

function gitBranch(): string {
  return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" }).trim();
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
// Where the migrations stand

/** Which of the rebuilt tables, the rebuild's log and the figures stamp this database has. */
async function schemaFacts(db: Client): Promise<SchemaFacts> {
  const { rows } = await db.query<SchemaFacts>(
    `SELECT to_regclass('trip') IS NOT NULL AND to_regclass('payment') IS NOT NULL
         AND to_regclass('dispute') IS NOT NULL AS "rebuilt",
       to_regclass('rebuild_log') IS NOT NULL AS "rebuildLog",
       EXISTS (SELECT 1 FROM pg_attribute
               WHERE attrelid = to_regclass('trip') AND attname = 'figures_stale_at' AND NOT attisdropped
       ) AS "figuresStamp"`
  );
  return rows[0];
}

// ---------------------------------------------------------------------------------------
// Stripe's facts, in the new model's terms (after-rebuild.rules.ts)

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

/** The disputes 0087 logged; once 0088 has dropped the log, the `legacy:` placeholders left. */
async function disputesToSync(db: Client, plan: Plan): Promise<LoggedDispute[]> {
  if (plan.disputes === "logged") {
    const { rows } = await db.query<LoggedDispute>(
      `SELECT DISTINCT d.id, d.stripe_dispute_id, d.payment_id, p.stripe_payment_intent_id AS intent
       FROM rebuild_log l JOIN dispute d ON d.id::text = l.ref_id JOIN payment p ON p.id = d.payment_id
       WHERE l.kind IN ('dispute_legacy_id', 'dispute_payment_guessed')
       ORDER BY d.stripe_dispute_id`
    );
    return rows;
  }
  const { rows } = await db.query<LoggedDispute>(
    `SELECT d.id, d.stripe_dispute_id, d.payment_id, p.stripe_payment_intent_id AS intent
     FROM dispute d JOIN payment p ON p.id = d.payment_id
     WHERE d.stripe_dispute_id LIKE 'legacy:%'
     ORDER BY d.stripe_dispute_id`
  );
  return rows;
}

async function syncDisputes(db: Client, stripe: Stripe | null, plan: Plan) {
  const rows = await disputesToSync(db, plan);
  if (plan.disputesNote) {
    const others = await db.query<{ n: string }>(
      "SELECT count(*) AS n FROM dispute WHERE stripe_dispute_id NOT LIKE 'legacy:%'"
    );
    console.log(`\nDisputes: ${plan.disputesNote}`);
    console.log(`  \`legacy:\` placeholders to re-sync: ${rows.length}. Other disputes, left as they are: ${others.rows[0].n}.`);
  } else {
    console.log(`\nDisputes to re-sync: ${rows.length}`);
  }
  if (!stripe) {
    console.log(`  Not asked (--no-stripe): ${rows.length}. Nothing written.`);
    return;
  }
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

async function backfillPayments(db: Client, stripe: Stripe | null) {
  // Every Stripe payment, so a wrong amount is listed on every run, not only the first.
  const { rows } = await db.query<StripePayment>(
    `SELECT id, stripe_payment_intent_id AS intent, stripe_checkout_session_id AS session, method, amount_cents
     FROM payment
     WHERE (stripe_payment_intent_id IS NOT NULL OR stripe_checkout_session_id IS NOT NULL)
       AND state IN ('SUCCEEDED', 'PROCESSING')
     ORDER BY created_at`
  );
  console.log(`\nStripe payments: ${rows.length}`);
  if (!stripe) {
    console.log(`  Not asked (--no-stripe): ${rows.length}. Nothing filled, no amount compared.`);
    return;
  }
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

async function listPending(db: Client, stripe: Stripe | null) {
  const { rows } = await db.query<{ id: string; number: number; amount_cents: string; session: string | null; created_at: Date }>(
    `SELECT p.id, t.number, p.amount_cents, p.stripe_checkout_session_id AS session, p.created_at
     FROM payment p JOIN trip t ON t.id = p.trip_id
     WHERE p.state = 'PENDING' ORDER BY p.created_at`
  );
  console.log(`\nPENDING payments: ${rows.length}`);
  for (const row of rows) {
    let stripeStatus = "no session";
    if (!stripe) stripeStatus = row.session ? "not asked (--no-stripe)" : "no session";
    else if (row.session) {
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
// 4. Trip figures

/** Marks every trip's stored figures behind, where the column exists. */
async function stampFigures(db: Client, plan: Plan) {
  if (!plan.stamp) {
    console.log(`\nTrip figures: ${plan.stampNote}`);
    return;
  }
  const stamped = await db.query("UPDATE trip SET figures_stale_at = now()");
  console.log(`\nTrip figures: marked ${stamped.rowCount ?? 0} trips behind. Run npm run db:figures next.`);
}

// ---------------------------------------------------------------------------------------

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      live: { type: "boolean", default: false },
      "url-env": { type: "string" },
      "no-stripe": { type: "boolean", default: false },
      "confirm-prod": { type: "string" },
    },
  });
  const target = resolveTarget({
    live: values.live,
    urlEnv: values["url-env"],
    noStripe: values["no-stripe"],
    confirmProd: values["confirm-prod"],
    env: process.env,
    branch: gitBranch,
  });
  console.log(`After the rebuild (${target.label}) on ${directHost(target.url.hostname)}`);

  const stripe = target.key === null ? null : new Stripe(target.key, { apiVersion: STRIPE_API_VERSION });
  const db = new Client(clientConfig(target.url));
  await db.connect();
  try {
    const plan = planFor(await schemaFacts(db), { noStripe: stripe === null });
    if (plan.refusal) throw new Refusal(plan.refusal);
    try {
      await syncDisputes(db, stripe, plan);
      await backfillPayments(db, stripe);
      await listPending(db, stripe);
    } finally {
      // Step 4, also after a failure: steps 1 and 2 commit a statement at a time. The plan
      // skips it with --no-stripe, which writes nothing.
      await stampFigures(db, plan);
    }
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Refusal ? `Refused: ${error.message}` : error);
  process.exitCode = 1;
});
