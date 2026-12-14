/**
 * The pure parts of after-rebuild.ts: which database and which Stripe key it may use,
 * Stripe's facts in the new model's terms, and what the script can do at the migration the
 * database has reached. No database, no environment and no Stripe here.
 */

import { Refusal, resolveTarget as resolveDatabase, type Env } from "./target.rules";

export { Refusal };

const LIVE_KEY = /^(sk|rk)_live_/;

function requireKey(env: Env, name: string): string {
  const key = env[name];
  if (!key) throw new Refusal(`${name} is not set.`);
  return key;
}

/**
 * Live keys go with the prod database only, and test keys (or no Stripe at all) with any
 * other. --live is prod: it needs the host typed back and the release branch checked out,
 * as db:migrate:prod and db:figures, since it writes to disputes, payments and trips. Any
 * other database is --url-env or DATABASE_URL, refused when it is the prod host or when
 * PROD_DATABASE_URL is unset (target.rules.ts). The database is settled before a key is
 * read, and `branch` is asked only for --live.
 */
export function resolveTarget(o: {
  live: boolean;
  urlEnv?: string;
  noStripe: boolean;
  confirmProd?: string;
  env: Env;
  branch: () => string;
}): { url: URL; key: string | null; label: string } {
  if (o.live && o.noStripe)
    throw new Refusal("--no-stripe is for rehearsals; --live is what asks Stripe on prod.");
  const { url, label } = resolveDatabase({
    prod: o.live,
    urlEnv: o.urlEnv,
    confirmProd: o.confirmProd,
    env: o.env,
    branch: o.branch,
    toDo: "write Stripe's facts to prod",
    prodFlag: "--live",
    defaultEnv: "DATABASE_URL",
  });
  if (o.live) {
    const key = requireKey(o.env, "STRIPE_LIVE_SECRET_KEY");
    if (!LIVE_KEY.test(key)) throw new Refusal("STRIPE_LIVE_SECRET_KEY is not a live key.");
    return { url, key, label: "live" };
  }
  if (o.noStripe) return { url, key: null, label: `no Stripe, ${label}` };
  const key = requireKey(o.env, "STRIPE_SECRET_KEY");
  if (LIVE_KEY.test(key))
    throw new Refusal("STRIPE_SECRET_KEY is a live key. Test mode needs a test key.");
  return { url, key, label: `test, ${label}` };
}

export type DisputeStatus = "OPEN" | "WON" | "LOST";
export type PaymentMethod = "CARD" | "BANK_DEBIT" | "BNPL";

/** ARCHITECTURE 4.7. A string, since this SDK's types don't list "prevented" yet. */
export function disputeStatus(status: string): DisputeStatus {
  if (status === "lost") return "LOST";
  if (status === "won" || status === "warning_closed" || status === "prevented") return "WON";
  return "OPEN";
}

/** The method a charge says; null when it names one the app doesn't sort. */
export function methodOf(type: string | undefined): PaymentMethod | null {
  if (type === "card" || type === "link") return "CARD";
  if (type === "us_bank_account") return "BANK_DEBIT";
  if (type === "affirm" || type === "klarna" || type === "afterpay_clearpay" || type === "zip")
    return "BNPL";
  return null;
}

export function idOf(value: string | { id: string } | null | undefined): string | null {
  if (value == null) return null;
  return typeof value === "string" ? value : value.id;
}

/**
 * What comes and goes between 0087 and the journal's end: the rebuilt tables (0084 to 0087
 * make them), the rebuild's log (0088 drops it) and the trip's figures stamp (0105 adds it).
 */
export type SchemaFacts = { rebuilt: boolean; rebuildLog: boolean; figuresStamp: boolean };

export type Plan = {
  /** Why it can't run here at all. */
  refusal: string | null;
  /** "logged": the disputes 0087 logged. "placeholders": the log is gone, so only `legacy:` ids. */
  disputes: "logged" | "placeholders";
  /** Said under the disputes heading when the log is gone. */
  disputesNote: string | null;
  /** Whether step 4 stamps: the column is there, and the run may write. */
  stamp: boolean;
  /** Said in place of the stamp when it hasn't. */
  stampNote: string | null;
};

/**
 * The cutover runs the script at 0087: the log is there and the stamp's column is not, so
 * step 4 is skipped (0105's column default marks every trip behind when it lands). After
 * 0088 the log is gone: a `legacy:` placeholder still says what it is, but the disputes
 * whose payment was guessed can't be told from the rest. With --no-stripe nothing is asked
 * and nothing is written, the stamp included: no money changed, so no figure is behind.
 */
export function planFor(facts: SchemaFacts, o: { noStripe: boolean }): Plan {
  const stamp = facts.figuresStamp && !o.noStripe;
  let stampNote: string | null = null;
  if (!facts.figuresStamp) {
    stampNote =
      "trip.figures_stale_at isn't here yet (0105 adds it, and its default marks every trip " +
      "behind), so nothing is stamped now.";
  } else if (o.noStripe) {
    stampNote = "not stamped (--no-stripe): nothing above was written, so no figure is behind.";
  }
  return {
    refusal: facts.rebuilt
      ? null
      : "This database has no trip, payment and dispute tables yet. Run it after 0087_rebuild-data.",
    disputes: facts.rebuildLog ? "logged" : "placeholders",
    disputesNote: facts.rebuildLog
      ? null
      : "rebuild_log is gone (0088 dropped it), so the disputes 0087 logged with a guessed payment " +
        "can't be found here and are not re-synced. The log is on the branch kept at 0087. " +
        "Only `legacy:` placeholders are looked up.",
    stamp,
    stampNote,
  };
}
