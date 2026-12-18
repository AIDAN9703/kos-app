#!/usr/bin/env tsx
/**
 * The pre-drop fix: exports, then clears, what the guards of 0088, 0100 and 0102 refuse on,
 * so the migrations after the rebuild run to the end. At the cutover it runs after 0087 and
 * the branch kept there, and before 0088 (SCHEMA §13).
 *
 *   npm run db:pre-drop-fix -- --url-env <NAME> [flags]                another database (a rehearsal)
 *   npm run db:pre-drop-fix -- --prod --confirm-prod=<host> [flags]    PROD_DATABASE_URL, from clean-branch
 *
 * One of the two must be given: there is no default database, so a run that names none is
 * refused (DATABASE_URL is the trial or a development database, and this script deletes).
 *
 *   --inactive-logins=deactivate|activate   what a login whose status isn't ACTIVE becomes
 *   --delete-reviews                        export every review whole, then delete it
 *   --out <folder>                          where the export goes (default ~/kos-cutover-exports)
 *   --dry-run                               counts only: nothing changes, no file is written
 *
 * What it clears, and nothing else:
 * - 0088: user.stripe_customer_id, on the logins whose Stripe customer id no customer row
 *   has (a guest who signed up and never booked: the rebuild made no customer to carry
 *   it). An id a customer row has is left alone. 0088 drops the column.
 * - 0100: boat.average_rating and total_reviews; user.terms_accepted_at and
 *   privacy_policy_accepted_at; the captain profile's wish-list fields (emergency contact,
 *   city, state, zip, licence image, bio, availability, the four lists, the agreement and
 *   the trips-completed count). 0100 drops all of these columns.
 * - 0102: user.status, set to ACTIVE, which 0102 then drops.
 *
 * Before anything is cleared, every value is written to a file: one JSON line per value
 * with its table, row id, column, the value and who it belongs to (an email or a boat's
 * name). A captain's emergency contact or a guest's terms date is real, and after 0100 the
 * file is the only copy outside the Neon branch kept at 0087. The folder must be outside
 * git (or ignored): the repo is public. The file is readable by its owner only. Keep it
 * with the company's records.
 *
 * Three things have no safe answer, so it refuses until told, and then clears nothing:
 * - A login whose status isn't ACTIVE. `deactivate` keeps it switched off the way the app
 *   does now (Better Auth's banned, with a reason; signed out everywhere, reset links
 *   spent; on its Activity). `activate` forgets the old status, so the login works unless
 *   it is deactivated already. Either way the old status is in the export.
 * - Reviews. --delete-reviews exports each row whole and deletes it.
 * - A CANCELLED campaign, an OUTSIDE_APP owner account or a WORKED commission (0102's
 *   other three clauses). It counts them and stops: none is expected, and what each becomes
 *   is a decision this script doesn't make.
 *
 * One transaction: the rows are locked, exported and cleared, the three guards' own
 * conditions are run and must pass, the file is written and synced, and only then is it
 * committed. Safe to repeat: a second run finds nothing, writes no file and exits 0. Where
 * 0088, 0100 or 0102 has already run, its part is skipped and said. It refuses a database
 * the rebuild hasn't reached.
 *
 * It prints counts and the host only: never a value, never the URL.
 */

import { execFileSync } from "node:child_process";
import { closeSync, fsyncSync, mkdirSync, openSync, rmSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { config } from "dotenv";
import { Client, type ClientConfig } from "pg";
import {
  CLEARS,
  GUARD_0088,
  GUARD_0100,
  GUARD_0102,
  Refusal,
  exportFileName,
  exportLine,
  inactiveLoginsChoice,
  refusals,
  resolveTarget,
  selectHeld,
  tally,
  updateHeld,
  type Clear,
  type Counts,
  type ExportRow,
  type InactiveLogins,
  type SchemaFacts,
} from "./pre-drop-fix.rules";

config({ path: ".env.local", quiet: true });

const DEFAULT_OUT = join(homedir(), "kos-cutover-exports");
const CHANNEL = "system:pre-drop-fix script";

type Cli = {
  label: string;
  url: URL;
  inactiveLogins: InactiveLogins | undefined;
  deleteReviews: boolean;
  out: string;
  dryRun: boolean;
};

function gitBranch(): string {
  return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" }).trim();
}

function readCli(argv: string[]): Cli {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      "url-env": { type: "string" },
      prod: { type: "boolean", default: false },
      "confirm-prod": { type: "string" },
      "inactive-logins": { type: "string" },
      "delete-reviews": { type: "boolean", default: false },
      out: { type: "string" },
      "dry-run": { type: "boolean", default: false },
    },
    allowPositionals: true,
  });
  if (positionals.length > 0) throw new Refusal(`Unexpected arguments: ${positionals.join(" ")}`);
  const target = resolveTarget({
    prod: values.prod,
    urlEnv: values["url-env"],
    confirmProd: values["confirm-prod"],
    env: process.env,
    branch: gitBranch,
  });
  return {
    ...target,
    inactiveLogins: inactiveLoginsChoice(values["inactive-logins"]),
    deleteReviews: values["delete-reviews"],
    out: resolve(values.out ?? DEFAULT_OUT),
    dryRun: values["dry-run"],
  };
}

/** Neon's sslmode and channel_binding, said in pg's terms (as the migration runner does). */
function clientConfig(url: URL): ClientConfig {
  const clean = new URL(url);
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
// The export file

/** Whether the folder is in a git checkout that would pick the file up. */
function trackedByGit(folder: string): boolean {
  const git = (args: string[]) =>
    execFileSync("git", ["-C", folder, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  try {
    if (git(["rev-parse", "--is-inside-work-tree"]) !== "true") return false;
  } catch {
    return false;
  }
  try {
    git(["check-ignore", "-q", "."]);
    return false;
  } catch {
    return true;
  }
}

/**
 * The folder, made if it isn't there, for its owner only. Refused inside git, before the
 * database is opened; what was made for the check is taken away again.
 */
function prepareFolder(folder: string) {
  const made = mkdirSync(folder, { recursive: true, mode: 0o700 });
  if (trackedByGit(folder)) {
    if (made) rmSync(made, { recursive: true, force: true });
    throw new Refusal(
      "--out is inside a git checkout and isn't ignored. The export holds personal details: " +
        "name a folder outside git."
    );
  }
}

/** Written whole and synced to disk before the commit that clears the values. */
function writeExport(path: string, header: object, rows: ExportRow[]) {
  const file = openSync(path, "wx", 0o600);
  try {
    writeSync(file, `${JSON.stringify(header)}\n${rows.map(exportLine).join("\n")}\n`);
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
}

// ---------------------------------------------------------------------------------------
// What the database has

async function schemaFacts(db: Client): Promise<SchemaFacts> {
  const column = (table: string, name: string) =>
    `EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('"${table}"')
       AND attname = '${name}' AND NOT attisdropped)`;
  const { rows } = await db.query<SchemaFacts>(
    `SELECT to_regclass('trip') IS NOT NULL AND to_regclass('commission') IS NOT NULL AS "rebuilt",
       ${column("user", "stripe_customer_id")} AS "before0088",
       ${column("user", "terms_accepted_at")} AND to_regclass('review') IS NOT NULL AS "before0100",
       ${column("user", "status")} AS "before0102"`
  );
  return rows[0];
}

async function count(db: Client, sql: string): Promise<number> {
  const { rows } = await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${sql}`);
  return Number(rows[0].n);
}

async function decisionCounts(db: Client, facts: SchemaFacts): Promise<Counts> {
  return {
    reviews: facts.before0100 ? await count(db, `"review"`) : 0,
    inactiveLogins: facts.before0102 ? await count(db, `"user" WHERE "status" <> 'ACTIVE'`) : 0,
    cancelledCampaigns: facts.before0102
      ? await count(db, `"marketing_campaign" WHERE "status" = 'CANCELLED'`)
      : 0,
    outsideAppOwners: facts.before0102
      ? await count(db, `"owner_account" WHERE "payout_method" = 'OUTSIDE_APP'`)
      : 0,
    workedCommissions: facts.before0102
      ? await count(db, `"commission" WHERE "role" = 'WORKED'`)
      : 0,
  };
}

// ---------------------------------------------------------------------------------------
// The clears. Each returns what it exported; the caller writes the file before the commit.

type Held = { id: string; value: unknown; who: string | null };

async function clearColumns(db: Client, migration: Clear["migration"]): Promise<ExportRow[]> {
  const out: ExportRow[] = [];
  for (const clear of CLEARS.filter((c) => c.migration === migration)) {
    const held = await db.query<Held>(selectHeld(clear));
    if (held.rows.length === 0) continue;
    const updated = await db.query(updateHeld(clear));
    if (updated.rowCount !== held.rows.length) {
      throw new Error(
        `${clear.table}.${clear.column}: exported ${held.rows.length} values but cleared ` +
          `${updated.rowCount}. Nothing was changed.`
      );
    }
    for (const row of held.rows) {
      out.push({ table: clear.table, column: clear.column, ...row });
    }
  }
  return out;
}

async function deleteReviews(db: Client): Promise<ExportRow[]> {
  const held = await db.query<Held>(
    `SELECT t."id"::text AS id, to_jsonb(t) AS value,
       (SELECT u."email" FROM "user" u WHERE u."id" = t."reviewer_id") AS who
     FROM "review" t ORDER BY 1 FOR UPDATE OF t`
  );
  if (held.rows.length === 0) return [];
  const deleted = await db.query(`DELETE FROM "review"`);
  if (deleted.rowCount !== held.rows.length) {
    throw new Error(
      `review: exported ${held.rows.length} rows but deleted ${deleted.rowCount}. Nothing was changed.`
    );
  }
  return held.rows.map((row) => ({ table: "review", column: "*", ...row }));
}

type Login = {
  id: string;
  email: string;
  status: string;
  banned: boolean | null;
  ban_reason: string | null;
  ban_expires: unknown;
};

/**
 * Every login whose status isn't ACTIVE gets ACTIVE, the only value 0102 lets through.
 * `deactivate` first switches off each one that isn't already, as the app's Deactivate
 * does (features/users/user.service.ts): banned with a reason and no end, its sessions and
 * unspent reset links deleted, and a line on its Activity.
 */
async function settleInactiveLogins(
  db: Client,
  choice: InactiveLogins
): Promise<{ rows: ExportRow[]; deactivated: number; sessions: number }> {
  const { rows: logins } = await db.query<Login>(
    `SELECT t."id"::text AS id, t."email", t."status"::text AS status, t."banned", t."ban_reason",
       to_jsonb(t."ban_expires") AS ban_expires
     FROM "user" t WHERE t."status" <> 'ACTIVE' ORDER BY 1 FOR UPDATE OF t`
  );
  const rows: ExportRow[] = [];
  let deactivated = 0;
  let sessions = 0;
  for (const login of logins) {
    const keep = (column: string, value: unknown) =>
      rows.push({ table: "user", id: login.id, column, value, who: login.email });
    keep("status", login.status);
    if (choice === "deactivate" && login.banned !== true) {
      keep("banned", login.banned);
      keep("ban_reason", login.ban_reason);
      keep("ban_expires", login.ban_expires);
      const reason = `Status was ${login.status} before the cutover`;
      await db.query(
        `UPDATE "user" SET "banned" = true, "ban_reason" = $2, "ban_expires" = NULL WHERE "id" = $1`,
        [login.id, reason]
      );
      const signedOut = await db.query(`DELETE FROM "session" WHERE "user_id" = $1`, [login.id]);
      await db.query(
        `DELETE FROM "auth_verification" WHERE "value" = $1 AND "identifier" LIKE 'reset-password:%'`,
        [login.id]
      );
      await db.query(
        `INSERT INTO event (subject_user_id, type, actor_kind, channel, summary)
         VALUES ($1, 'user.deactivated', 'SYSTEM', $2, $3)`,
        [login.id, CHANNEL, `Deactivated at the cutover: its old status was ${login.status}`]
      );
      deactivated += 1;
      sessions += signedOut.rowCount ?? 0;
    }
  }
  const updated = await db.query(
    `UPDATE "user" SET "status" = 'ACTIVE' WHERE "status" <> 'ACTIVE'`
  );
  if (updated.rowCount !== logins.length) {
    throw new Error(
      `user.status: exported ${logins.length} values but changed ${updated.rowCount}. Nothing was changed.`
    );
  }
  return { rows, deactivated, sessions };
}

/** The guard's own condition, as the migration will ask it. */
async function guardHolds(db: Client, condition: string): Promise<boolean> {
  const { rows } = await db.query<{ holds: boolean }>(`SELECT (${condition}) AS holds`);
  return rows[0].holds;
}

// ---------------------------------------------------------------------------------------

async function main() {
  const cli = readCli(process.argv.slice(2));
  const host = cli.url.hostname;
  console.log(`Pre-drop fix on ${host} (${cli.label}${cli.dryRun ? ", dry run" : ""})`);
  if (!cli.dryRun) prepareFolder(cli.out);

  const db = new Client(clientConfig(cli.url));
  await db.connect();
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL lock_timeout = '10s'");
    const facts = await schemaFacts(db);
    if (!facts.rebuilt) {
      throw new Refusal(
        "This database has no trip and commission tables yet. Run it after 0087_rebuild-data."
      );
    }
    if (!facts.before0088) console.log("0088 has run here already: its part is skipped.");
    if (!facts.before0100) console.log("0100 has run here already: its part is skipped.");
    if (!facts.before0102) console.log("0102 has run here already: its part is skipped.");

    const reasons = refusals(await decisionCounts(db, facts), cli);
    if (reasons.length > 0) {
      for (const reason of reasons.slice(0, -1)) console.error(`Refused: ${reason}`);
      throw new Refusal(`${reasons.at(-1)}\nNothing was exported or cleared.`);
    }

    const rows: ExportRow[] = [];
    if (facts.before0088) rows.push(...(await clearColumns(db, "0088")));
    if (facts.before0100) {
      rows.push(...(await clearColumns(db, "0100")));
      if (cli.deleteReviews) rows.push(...(await deleteReviews(db)));
    }
    let logins = { deactivated: 0, sessions: 0 };
    if (facts.before0102 && cli.inactiveLogins) {
      const settled = await settleInactiveLogins(db, cli.inactiveLogins);
      rows.push(...settled.rows);
      logins = settled;
    }

    if (facts.before0088 && (await guardHolds(db, GUARD_0088)))
      throw new Error("0088's guard would still refuse after the clear. Nothing was changed.");
    if (facts.before0100 && (await guardHolds(db, GUARD_0100)))
      throw new Error("0100's guard would still refuse after the clear. Nothing was changed.");
    if (facts.before0102 && (await guardHolds(db, GUARD_0102)))
      throw new Error("0102's guard would still refuse after the clear. Nothing was changed.");

    if (rows.length === 0) {
      await db.query("ROLLBACK");
      console.log(
        "Nothing to clear: the guards of 0088, 0100 and 0102 pass as it is. No file written."
      );
      return;
    }
    for (const { what, values } of tally(rows)) console.log(`  ${what.padEnd(40)} ${values}`);
    if (logins.deactivated > 0) {
      console.log(
        `  Deactivated ${logins.deactivated} login(s), ending ${logins.sessions} session(s).`
      );
    }

    if (cli.dryRun) {
      await db.query("ROLLBACK");
      console.log(`Dry run: ${rows.length} values would be exported and cleared. Nothing changed.`);
      return;
    }
    const at = new Date();
    const path = join(cli.out, exportFileName(host, at));
    writeExport(
      path,
      {
        export: "pre-drop-fix",
        host,
        at: at.toISOString(),
        inactiveLogins: cli.inactiveLogins ?? null,
        values: rows.length,
      },
      rows
    );
    console.log(`Exported ${rows.length} values to ${path}`);
    try {
      await db.query("COMMIT");
    } catch (error) {
      console.error("The commit failed: the file was written, but nothing was cleared.");
      throw error;
    }
    console.log("Cleared. The guards of 0088, 0100 and 0102 pass now.");
  } catch (error) {
    await db.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  if (error instanceof Refusal) console.error(`Refused: ${error.message}`);
  else console.error(error instanceof Error ? `Failed: ${error.message}` : error);
  process.exitCode = 1;
});
