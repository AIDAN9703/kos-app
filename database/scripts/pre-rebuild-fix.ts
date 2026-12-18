#!/usr/bin/env tsx
/**
 * The pre-rebuild fix: exports, then removes, the old payment rows that pay for a booking
 * that is gone, so 0087 runs to the end. At the cutover it runs on the old schema, before
 * the migration through 0087 (SCHEMA §13).
 *
 *   npm run db:pre-rebuild-fix -- --url-env <NAME> [flags]                another database (a rehearsal)
 *   npm run db:pre-rebuild-fix -- --prod --confirm-prod=<host> [flags]    PROD_DATABASE_URL, from clean-branch
 *
 * One of the two must be given: there is no default database, so a run that names none is
 * refused (DATABASE_URL is the trial or a development database, and this script deletes).
 *
 *   --orphan-payments=remove   export each such row whole, then delete it
 *   --out <folder>             where the export goes (default ~/kos-cutover-exports)
 *   --dry-run                  counts only: nothing changes, no file is written (the delete
 *                              is tried and rolled back)
 *
 * What it removes, and nothing else: a row of the old payment table whose payable_type is
 * BOOKING and whose payable_id is the id of no booking, whatever its status. The old app
 * let a booking be deleted and left its payment behind. 0087 carries a payment by joining
 * it to its booking, so such a row is carried nowhere and 0087's own V4 checks refuse the
 * whole rebuild ("money received differs", "legacy payment row not mapped").
 *
 * It changes nothing until told: whether such a payment may go is a decision (Aidan,
 * 2026-12-18: the one on production was cancelled or a test). Without
 * --orphan-payments=remove it prints what it found and refuses, a dry run included.
 *
 * No flag gets these past, because each needs a person's decision:
 * - A row that is itself a refund (payment_type REFUND).
 * - A refund row that points at one of them (payment.refunded_payment_id).
 * - An owner payout that points at one of them (owner_payout.payment_id).
 * Both pointers are ON DELETE SET NULL, so the delete would quietly empty them: they are
 * counted before it, while the rows are locked.
 *
 * One transaction: the rows are locked and counted, each is written whole to the file as
 * one JSON line and the file is synced, the rows are deleted, and the condition is asked
 * again and must find none. Only then is it committed. If anything after the file fails,
 * it is all rolled back and it says the file's rows are still in the database.
 * The folder must be outside git (or ignored): the repo is public. The file is readable
 * by its owner only. Keep it with the company's records: it is the only copy outside the
 * Neon branch kept before the rebuild.
 *
 * Safe to repeat: a second run finds nothing, writes no file and exits 0. Where the
 * rebuild has already run (the old payment table is renamed or dropped) it says so and
 * exits 0 without reading a row. It refuses a database that looks like neither.
 *
 * It prints counts, sums per status and the host only: never a value of a row, never the
 * URL.
 */

import { execFileSync } from "node:child_process";
import { closeSync, fsyncSync, mkdirSync, openSync, rmSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { config } from "dotenv";
import { Client, type ClientConfig } from "pg";
import {
  COUNT_ORPHANS,
  COUNT_PAYOUTS_ON,
  COUNT_REFUNDS_ON,
  DELETE_ORPHANS,
  Refusal,
  SELECT_ORPHANS,
  exportFileName,
  exportLine,
  orphanPaymentsChoice,
  refusals,
  resolveTarget,
  standing,
  tally,
  type Held,
  type OrphanPayments,
  type SchemaFacts,
} from "./pre-rebuild-fix.rules";

config({ path: ".env.local", quiet: true });

const DEFAULT_OUT = join(homedir(), "kos-cutover-exports");

type Cli = {
  label: string;
  url: URL;
  orphanPayments: OrphanPayments | undefined;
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
      "orphan-payments": { type: "string" },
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
    orphanPayments: orphanPaymentsChoice(values["orphan-payments"]),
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
// The export file (as the pre-drop fix makes its own)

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
      "--out is inside a git checkout and isn't ignored. The export holds payment records: " +
        "name a folder outside git."
    );
  }
}

/** Written whole and synced to disk before the rows are deleted. */
function writeExport(path: string, header: object, rows: Held[]) {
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
    `SELECT (${column("payment", "payable_type")} AND ${column("payment", "refunded_payment_id")}
         AND ${column("owner_payout", "payment_id")} AND to_regclass('booking') IS NOT NULL) AS "old",
       (to_regclass('legacy_payment') IS NOT NULL OR to_regclass('trip') IS NOT NULL) AS "rebuilt"`
  );
  return rows[0];
}

async function count(db: Client, sql: string, values: unknown[] = []): Promise<number> {
  const { rows } = await db.query<{ n: string }>(sql, values);
  return Number(rows[0].n);
}

// ---------------------------------------------------------------------------------------

async function main() {
  const cli = readCli(process.argv.slice(2));
  const host = cli.url.hostname;
  console.log(`Pre-rebuild fix on ${host} (${cli.label}${cli.dryRun ? ", dry run" : ""})`);
  if (cli.orphanPayments && !cli.dryRun) prepareFolder(cli.out);

  const db = new Client(clientConfig(cli.url));
  await db.connect();
  /** The export, once it is on disk, and whether the commit was reached. */
  let written: string | undefined;
  let committing = false;
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL lock_timeout = '10s'");
    if (standing(await schemaFacts(db)) === "rebuilt") {
      await db.query("ROLLBACK");
      console.log(
        "The rebuild has run here already: the old payment table is renamed or dropped. " +
          "Nothing to do."
      );
      return;
    }

    const { rows: held } = await db.query<Held>(SELECT_ORPHANS);
    if (held.length === 0) {
      await db.query("ROLLBACK");
      console.log(
        "Nothing to remove: every payment row pays for a booking that is there. No file written."
      );
      return;
    }
    console.log(`${held.length} payment row(s) pay for a booking that is gone:`);
    for (const { status, rows, cents } of tally(held)) {
      console.log(
        `  ${status.padEnd(12)} ${String(rows).padStart(5)} row(s) ${String(cents).padStart(13)} cents`
      );
    }

    const ids = held.map((row) => row.id);
    const reasons = refusals(
      {
        orphans: held.length,
        refundRows: held.filter((row) => row.type === "REFUND").length,
        refundsOn: await count(db, COUNT_REFUNDS_ON, [ids]),
        payoutsOn: await count(db, COUNT_PAYOUTS_ON, [ids]),
      },
      cli
    );
    if (reasons.length > 0) {
      for (const reason of reasons.slice(0, -1)) console.error(`Refused: ${reason}`);
      throw new Refusal(`${reasons.at(-1)}\nNothing was exported or removed.`);
    }

    if (!cli.dryRun) {
      const at = new Date();
      const path = join(cli.out, exportFileName(host, at));
      writeExport(
        path,
        {
          export: "pre-rebuild-fix",
          host,
          at: at.toISOString(),
          orphanPayments: cli.orphanPayments,
          rows: held.length,
        },
        held
      );
      written = path;
      console.log(`Exported ${held.length} row(s) to ${path}`);
    }

    const deleted = await db.query(DELETE_ORPHANS, [ids]);
    if (deleted.rowCount !== held.length) {
      throw new Error(
        `payment: locked ${held.length} row(s) but the delete took ${deleted.rowCount}.`
      );
    }
    const left = await count(db, COUNT_ORPHANS);
    if (left > 0) {
      throw new Error(
        `${left} more payment row(s) on a missing booking appeared while this ran. Run it again.`
      );
    }

    if (cli.dryRun) {
      await db.query("ROLLBACK");
      console.log(`Dry run: ${held.length} row(s) would be exported and removed. Nothing changed.`);
      return;
    }
    committing = true;
    await db.query("COMMIT");
    written = undefined;
    console.log("Removed. Every payment row that is left pays for a booking that is there.");
  } catch (error) {
    await db.query("ROLLBACK").catch(() => undefined);
    if (written) {
      console.error(
        committing
          ? `The commit failed. The file was written (${written}). Run it again: it finds ` +
              "the rows if they are still in the database."
          : `Rolled back: no row was removed. The file was written all the same (${written}); ` +
              "its rows are still in the database."
      );
    }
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
