/**
 * The pure parts of pre-rebuild-fix.ts: which database it may run on, where that database
 * stands, which old payment rows pay for a booking that is gone, what needs a person
 * instead of a flag, and the shape of the export. No database, no environment and no file
 * read here: the script passes them in.
 */

import { exportLine as valueLine } from "./pre-drop-fix.rules";
import { Refusal, directHost, resolveTarget as resolveDatabase, type Env } from "./target.rules";

export { Refusal };

// ---------------------------------------------------------------------------------------
// Where it runs

/**
 * As the pre-drop fix: prod needs --prod, its host typed back and the release branch
 * checked out. Any other database must be named with --url-env: there is no default, so a
 * run that names nothing removes nothing (DATABASE_URL is the trial or a development
 * database, and this script deletes). The named one is refused when it is the prod host,
 * and when PROD_DATABASE_URL is unset, since the prod host can't be ruled out then.
 * `branch` is asked only for prod.
 */
export function resolveTarget(o: {
  prod: boolean;
  urlEnv?: string;
  confirmProd?: string;
  env: Env;
  branch: () => string;
}): { label: string; url: URL } {
  return resolveDatabase({ ...o, toDo: "remove these payments on prod" });
}

// ---------------------------------------------------------------------------------------
// Where the database stands

/** What the database has, read from its catalog. */
export type SchemaFacts = {
  /**
   * The old tables under their old names: payment with payable_type and
   * refunded_payment_id, owner_payout with payment_id, and booking. 0084 renames payment
   * and owner_payout, and the payment table 0085 makes has neither of those two columns.
   */
  old: boolean;
  /** legacy_payment or trip is there: the rebuild group (0084 to 0087) has run. */
  rebuilt: boolean;
};

/**
 * Before the rebuild, where the fix works, or after it, where there is nothing left for it
 * to do. A database that looks like both or like neither is refused: this script deletes,
 * and only from the old payment table.
 */
export function standing(facts: SchemaFacts): "before" | "rebuilt" {
  if (facts.old && !facts.rebuilt) return "before";
  if (facts.rebuilt && !facts.old) return "rebuilt";
  throw new Refusal(
    facts.old
      ? "This database has the old payment and booking tables and the rebuilt ones at once. " +
        "Nothing was read or changed."
      : "This database has neither the old payment, owner_payout and booking tables nor the " +
        "rebuilt ones. Nothing was read or changed."
  );
}

// ---------------------------------------------------------------------------------------
// The rows

/**
 * An old payment row that pays for a booking that is gone, over the alias `p`, whatever
 * its status. 0087 carries a payment by joining it to its booking's row in
 * rebuild_booking_map (R9), and V1 holds that map to exactly the rows of booking. So a
 * payment this matches is carried nowhere, and V4 refuses: "money received differs" when
 * it was received, "legacy payment row not mapped" in any status.
 */
export const ORPHAN_WHERE = `p."payable_type" = 'BOOKING'
    AND NOT EXISTS (SELECT 1 FROM "booking" b WHERE b."id" = p."payable_id")`;

/** One such row, locked: what the summary reads of it, and the row whole for the export. */
export type Held = { id: string; status: string; type: string; cents: string; row: unknown };

export const SELECT_ORPHANS =
  `SELECT p."id"::text AS id, p."status"::text AS status, p."payment_type"::text AS type, ` +
  `p."amount_cents"::text AS cents, to_jsonb(p) AS row ` +
  `FROM "payment" p WHERE ${ORPHAN_WHERE} ORDER BY 1 FOR UPDATE OF p`;

/** The rows that were locked and exported ($1, their ids), each only while it is still one. */
export const DELETE_ORPHANS =
  `DELETE FROM "payment" p WHERE p."id" = ANY($1::uuid[]) ` + `AND ${ORPHAN_WHERE}`;

/** Asked again after the delete: it must count none. */
export const COUNT_ORPHANS = `SELECT count(*) AS n FROM "payment" p WHERE ${ORPHAN_WHERE}`;

/**
 * What points at the locked rows ($1, their ids): the only two foreign keys to the old
 * payment table. Both are ON DELETE SET NULL (0068, 0078), so the delete itself would
 * empty the pointer and a count taken after it could never find one. These are asked
 * before the delete, with the rows locked: a new pointer needs a key lock on the row it
 * points at, so none can arrive in between.
 */
export const COUNT_REFUNDS_ON =
  `SELECT count(*) AS n FROM "payment" r ` + `WHERE r."refunded_payment_id" = ANY($1::uuid[])`;
export const COUNT_PAYOUTS_ON =
  `SELECT count(*) AS n FROM "owner_payout" o ` + `WHERE o."payment_id" = ANY($1::uuid[])`;

/** Rows and cents per status, for the summary: counts and sums only, never a value of a row. */
export function tally(
  rows: Pick<Held, "status" | "cents">[]
): { status: string; rows: number; cents: number }[] {
  const byStatus = new Map<string, { rows: number; cents: number }>();
  for (const row of rows) {
    const line = byStatus.get(row.status) ?? { rows: 0, cents: 0 };
    byStatus.set(row.status, { rows: line.rows + 1, cents: line.cents + Number(row.cents) });
  }
  return [...byStatus]
    .map(([status, line]) => ({ status, ...line }))
    .sort((a, b) => a.status.localeCompare(b.status));
}

// ---------------------------------------------------------------------------------------
// What has no safe answer

/** What happens to a payment whose booking is gone. Removing it is the only answer on offer. */
export type OrphanPayments = "remove";

export function orphanPaymentsChoice(value: string | undefined): OrphanPayments | undefined {
  if (value === undefined || value === "remove") return value;
  throw new Refusal("--orphan-payments takes one value: remove.");
}

export type Counts = {
  /** Payment rows whose booking is gone. */
  orphans: number;
  /** Of those, the rows that are themselves a refund (payment_type REFUND). */
  refundRows: number;
  /** Refund rows that point at one of them (payment.refunded_payment_id). */
  refundsOn: number;
  /** Owner payouts that point at one of them (owner_payout.payment_id). */
  payoutsOn: number;
};

/**
 * Why the fix can't run as asked: every reason at once, so one read of the output settles
 * it. Nothing is exported or removed while any stands. The choice gets a payment out of
 * the way; no flag gets a refund or an owner payout past, because money that went back to
 * a guest or out to an owner is a person's decision.
 */
export function refusals(counts: Counts, flags: { orphanPayments?: OrphanPayments }): string[] {
  const out: string[] = [];
  if (counts.orphans > 0 && flags.orphanPayments === undefined) {
    out.push(
      `${counts.orphans} payment row(s) pay for a booking that is gone. 0087 carries a payment ` +
        "by its booking, so it would carry these nowhere and its V4 checks would refuse. Pass " +
        "--orphan-payments=remove to export each row whole and delete it."
    );
  }
  if (counts.refundRows > 0) {
    out.push(
      `${counts.refundRows} of those row(s) are refunds (payment_type REFUND). This script ` +
        "doesn't decide what happens to a refund."
    );
  }
  if (counts.refundsOn > 0) {
    out.push(
      `${counts.refundsOn} refund row(s) point at one of them (payment.refunded_payment_id). ` +
        "This script doesn't decide what happens to a refund on such a payment."
    );
  }
  if (counts.payoutsOn > 0) {
    out.push(
      `${counts.payoutsOn} owner payout(s) point at one of them (owner_payout.payment_id). ` +
        "This script doesn't decide what happens to an owner payout on such a payment."
    );
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// The export

/**
 * A removed row, whole, as a line of the export file (JSON Lines): the pre-drop fix's line
 * for a whole row, so one reader takes both files. `who` is empty: the booking that named
 * the guest is gone.
 */
export function exportLine(row: Pick<Held, "id" | "row">): string {
  return valueLine({ table: "payment", id: row.id, column: "*", value: row.row, who: null });
}

/** The export's name: where it was taken (the host's first label) and when (UTC). */
export function exportFileName(host: string, at: Date): string {
  const stamp = at.toISOString().replace(/\D/g, "").slice(0, 14);
  return `pre-rebuild-fix-${directHost(host).split(".")[0]}-${stamp}.jsonl`;
}
