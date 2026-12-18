/**
 * The pure parts of pre-drop-fix.ts: which database it may run on, what 0088's, 0100's and
 * 0102's guards refuse on, which of that has a safe answer, and the shape of the export. No
 * database, no environment and no file read here: the script passes them in.
 */

import {
  PROD_BRANCH,
  Refusal,
  directHost,
  resolveTarget as resolveDatabase,
  type Env,
} from "./target.rules";

export { PROD_BRANCH, Refusal, directHost };

// ---------------------------------------------------------------------------------------
// Where it runs

/**
 * Prod needs --prod, its host typed back and the release branch checked out, as
 * db:migrate:prod and db:figures. Any other database must be named with --url-env: there
 * is no default, so a run that names nothing clears nothing (DATABASE_URL is the trial or
 * a development database, and this script deletes). The named one is refused when it is
 * the prod host, and when PROD_DATABASE_URL is unset, since the prod host can't be ruled
 * out then. `branch` is asked only for prod.
 */
export function resolveTarget(o: {
  prod: boolean;
  urlEnv?: string;
  confirmProd?: string;
  env: Env;
  branch: () => string;
}): { label: string; url: URL } {
  return resolveDatabase({ ...o, toDo: "clear these values on prod" });
}

// ---------------------------------------------------------------------------------------
// What the three guards refuse on

/**
 * The condition of 0100's guard and of 0102's, word for word (the test compares them with
 * the migration files). The script runs all three guards after it has cleared, inside its
 * transaction, and commits only when none holds any more.
 */
export const GUARD_0100 = `EXISTS (SELECT 1 FROM "review")
    OR EXISTS (SELECT 1 FROM "boat" WHERE "average_rating" IS NOT NULL OR coalesce("total_reviews", 0) <> 0)
    OR EXISTS (SELECT 1 FROM "user" WHERE "terms_accepted_at" IS NOT NULL OR "privacy_policy_accepted_at" IS NOT NULL)
    OR EXISTS (
      SELECT 1 FROM "captain_profile"
      WHERE num_nonnulls("emergency_contact_name", "emergency_contact_phone", "city", "state", "zip",
          "license_image_url", "bio", "availability", "agreement_signed_at") > 0
        OR coalesce(cardinality("certifications"), 0) + coalesce(cardinality("specialties"), 0)
          + coalesce(cardinality("languages"), 0) + coalesce(cardinality("preferred_boat_types"), 0) > 0
        OR coalesce("agreement_signed", false)
        OR coalesce("total_trips_completed", 0) <> 0
    )`;

export const GUARD_0102 = `EXISTS (SELECT 1 FROM "user" WHERE "status" <> 'ACTIVE')
    OR EXISTS (SELECT 1 FROM "marketing_campaign" WHERE "status" = 'CANCELLED')
    OR EXISTS (SELECT 1 FROM "owner_account" WHERE "payout_method" = 'OUTSIDE_APP')
    OR EXISTS (SELECT 1 FROM "commission" WHERE "role" = 'WORKED')`;

/**
 * 0088's guard is written another way: it lists the logins it refuses on (SELECT
 * array_agg(...) INTO missing FROM "user" u WHERE ...) and refuses when anyone is on the
 * list (IF missing IS NOT NULL THEN). GUARD_0088_WHERE is that WHERE, word for word (the
 * test compares it with the migration file). GUARD_0088 asks the same of the same rows as
 * one condition, so the script runs it the way it runs the other two.
 */
export const GUARD_0088_WHERE = `nullif(btrim(u.stripe_customer_id), '') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM customer c WHERE c.stripe_customer_id = btrim(u.stripe_customer_id))`;

export const GUARD_0088 = `EXISTS (SELECT 1 FROM "user" u WHERE ${GUARD_0088_WHERE})`;

/** The IF condition of a migration's guard, as the file has it. */
export function guardCondition(migrationSql: string): string {
  const match = /\n\s*IF ([\s\S]*?)\n\s*THEN\n/.exec(migrationSql);
  if (!match) throw new Error("The migration has no guard of the shape IF ... THEN.");
  return match[1];
}

/**
 * The WHERE of a guard that lists rows instead, as the file has it. The rest of the guard
 * must be as GUARD_0088 takes it to be, or there is no match: a plain array_agg of the
 * rows of "user" u, and a refusal when the list isn't NULL (when a row matched).
 */
export function guardListWhere(migrationSql: string): string {
  const match =
    /\n\s*SELECT array_agg\([^;()]*\) INTO (\w+)\s+FROM "user" u\s+WHERE ([^;]+);\s*\n\s*IF \1 IS NOT NULL THEN\n/.exec(
      migrationSql
    );
  if (!match) {
    throw new Error(
      'The migration has no guard of the shape SELECT array_agg(...) INTO <list> FROM "user" u ' +
        "WHERE ...; IF <list> IS NOT NULL THEN."
    );
  }
  return match[2];
}

/** One spelling of a condition, so only its words are compared. */
export function sameWords(sql: string): string {
  return sql.replace(/\s+/g, " ").trim();
}

/**
 * One column a guard reads, on one table: when a row holds a value there (`held`), and
 * what the column is set to so the guard passes (`cleared`). Both are SQL over the alias
 * `t`. `who` names the row for whoever reads the export (an email, a boat's name).
 */
export type Clear = {
  migration: "0088" | "0100";
  table: string;
  idColumn: string;
  column: string;
  held: string;
  cleared: string;
  who: string;
};

const USER_EMAIL = `t."email"`;
const CAPTAIN_EMAIL = `(SELECT u."email" FROM "user" u WHERE u."id" = t."user_id")`;

function nullable(table: string, idColumn: string, who: string, column: string): Clear {
  return {
    migration: "0100",
    table,
    idColumn,
    column,
    held: `t."${column}" IS NOT NULL`,
    cleared: "NULL",
    who,
  };
}

function captainList(column: string): Clear {
  return {
    migration: "0100",
    table: "captain_profile",
    idColumn: "user_id",
    column,
    // An empty list passes the guard, so it is left as it is.
    held: `coalesce(cardinality(t."${column}"), 0) > 0`,
    cleared: "NULL",
    who: CAPTAIN_EMAIL,
  };
}

/**
 * Every value a guard reads that can simply be cleared once it is exported: the Stripe
 * customer ids 0088's guard lists, in the column 0088 then drops, and the columns 0100's
 * guard reads and 0100 then drops. Reviews are rows, not values, and go only when asked
 * (--delete-reviews).
 */
export const CLEARS: Clear[] = [
  {
    migration: "0088",
    table: "user",
    idColumn: "id",
    column: "stripe_customer_id",
    // Only the logins 0088's guard lists, in the guard's own words: a guest who signed up
    // and never booked has no customer row to carry the id. An id a customer row has stays.
    held: `t."id" IN (SELECT u.id FROM "user" u WHERE ${GUARD_0088_WHERE})`,
    cleared: "NULL",
    who: USER_EMAIL,
  },
  nullable("boat", "id", `t."name"`, "average_rating"),
  {
    migration: "0100",
    table: "boat",
    idColumn: "id",
    column: "total_reviews",
    held: `coalesce(t."total_reviews", 0) <> 0`,
    cleared: "0",
    who: `t."name"`,
  },
  nullable("user", "id", USER_EMAIL, "terms_accepted_at"),
  nullable("user", "id", USER_EMAIL, "privacy_policy_accepted_at"),
  ...[
    "emergency_contact_name",
    "emergency_contact_phone",
    "city",
    "state",
    "zip",
    "license_image_url",
    "bio",
    "availability",
    "agreement_signed_at",
  ].map((column) => nullable("captain_profile", "user_id", CAPTAIN_EMAIL, column)),
  ...["certifications", "specialties", "languages", "preferred_boat_types"].map(captainList),
  {
    migration: "0100",
    table: "captain_profile",
    idColumn: "user_id",
    column: "agreement_signed",
    held: `coalesce(t."agreement_signed", false)`,
    cleared: "false",
    who: CAPTAIN_EMAIL,
  },
  {
    migration: "0100",
    table: "captain_profile",
    idColumn: "user_id",
    column: "total_trips_completed",
    held: `coalesce(t."total_trips_completed", 0) <> 0`,
    cleared: "0",
    who: CAPTAIN_EMAIL,
  },
];

/** The rows the clear is about to change, locked, with the value each holds. */
export function selectHeld(c: Clear): string {
  return (
    `SELECT t."${c.idColumn}"::text AS id, to_jsonb(t."${c.column}") AS value, ${c.who} AS who ` +
    `FROM "${c.table}" t WHERE ${c.held} ORDER BY 1 FOR UPDATE OF t`
  );
}

export function updateHeld(c: Clear): string {
  return `UPDATE "${c.table}" t SET "${c.column}" = ${c.cleared} WHERE ${c.held}`;
}

// ---------------------------------------------------------------------------------------
// What has no safe answer

/** What happens to a login whose status isn't ACTIVE: 0102 drops the column. */
export type InactiveLogins = "deactivate" | "activate";

export function inactiveLoginsChoice(value: string | undefined): InactiveLogins | undefined {
  if (value === undefined || value === "deactivate" || value === "activate") return value;
  throw new Refusal("--inactive-logins is deactivate or activate.");
}

/** Which of the three migrations is still ahead of this database, and whether the rebuild is behind it. */
export type SchemaFacts = {
  rebuilt: boolean;
  before0088: boolean;
  before0100: boolean;
  before0102: boolean;
};

/** The rows only a person can decide on. Zero where the migration that asks has already run. */
export type Counts = {
  reviews: number;
  inactiveLogins: number;
  cancelledCampaigns: number;
  outsideAppOwners: number;
  workedCommissions: number;
};

/**
 * Why the fix can't run as asked: every reason at once, so one read of the output settles
 * the flags. Nothing is exported or cleared while any stands.
 */
export function refusals(
  counts: Counts,
  flags: { inactiveLogins?: InactiveLogins; deleteReviews: boolean }
): string[] {
  const out: string[] = [];
  if (counts.reviews > 0 && !flags.deleteReviews) {
    out.push(
      `${counts.reviews} review(s) exist, and 0100 drops the table. Pass --delete-reviews to ` +
        "export every row whole and delete it, or move them somewhere kept first."
    );
  }
  if (counts.inactiveLogins > 0 && flags.inactiveLogins === undefined) {
    out.push(
      `${counts.inactiveLogins} login(s) have a status that isn't ACTIVE, and 0102 drops the ` +
        "column. Pass --inactive-logins=deactivate (it stays switched off: deactivated, signed " +
        "out everywhere) or --inactive-logins=activate (the old status is forgotten and the " +
        "login works, unless it is deactivated already)."
    );
  }
  if (counts.cancelledCampaigns > 0) {
    out.push(
      `${counts.cancelledCampaigns} marketing campaign(s) are CANCELLED, a status 0102 removes. ` +
        "This script doesn't decide what they become (DRAFT, or deleted)."
    );
  }
  if (counts.outsideAppOwners > 0) {
    out.push(
      `${counts.outsideAppOwners} owner account(s) are paid OUTSIDE_APP, a method 0102 removes. ` +
        "This script doesn't decide what they become (ZELLE, or none)."
    );
  }
  if (counts.workedCommissions > 0) {
    out.push(
      `${counts.workedCommissions} commission(s) have the role WORKED, which 0102 removes. ` +
        "This script doesn't decide what happens to them."
    );
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// The export

/** One value as it was before it was cleared. `column` is `*` for a whole row. */
export type ExportRow = {
  table: string;
  id: string;
  column: string;
  value: unknown;
  who: string | null;
};

/** A line of the export file (JSON Lines), keys in the order they are read. */
export function exportLine(row: ExportRow): string {
  return JSON.stringify({
    table: row.table,
    id: row.id,
    column: row.column,
    value: row.value,
    who: row.who,
  });
}

/** The export's name: where it was taken (the host's first label) and when (UTC). */
export function exportFileName(host: string, at: Date): string {
  const stamp = at.toISOString().replace(/\D/g, "").slice(0, 14);
  return `pre-drop-fix-${directHost(host).split(".")[0]}-${stamp}.jsonl`;
}

/** Rows per table and column, for the summary: counts only, never a value. */
export function tally(rows: ExportRow[]): { what: string; values: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const what = `${row.table}.${row.column}`;
    counts.set(what, (counts.get(what) ?? 0) + 1);
  }
  return [...counts].map(([what, values]) => ({ what, values }));
}
