#!/usr/bin/env tsx
/**
 * Rehearses the whole cutover chain on a throwaway Neon branch, in the night's order
 * (SCHEMA §11 and §13): the pre-rebuild fix, the rebuild group (0084–0087), the report,
 * after-rebuild, the pre-drop fix, the migrations after it (0088 on), and the trip figures.
 *
 *   npm run db:rehearse -- [--fixtures] [--overlap] [--keep] [--name <branch>]
 *                          [--parent <neon branch>] [--orphan-payments=remove]
 *                          [--inactive-logins=deactivate|activate] [--delete-reviews]
 *                          [--fix-out <folder>]
 *   npm run db:rehearse -- --report <ENV_NAME>        print rebuild-report.sql, nothing else
 *   npm run db:rehearse -- --checks <ENV_NAME>        print the cutover checks, nothing else
 *
 * 1. Creates the branch (rh-<timestamp>, or --name) from redesign-base, which is never
 *    migrated, or from --parent (a copy of production, say), and reads its connection
 *    string from the neon CLI.
 * 2. Refuses unless the branch is one this run made: the name was free before, the branch
 *    is new, its parent is the one asked for, it is neither the default nor a protected
 *    branch, and the connection string is its own endpoint's. Refuses too unless its host
 *    differs from PROD_DATABASE_URL's and DATABASE_URL's (with PROD_DATABASE_URL unset it
 *    can't tell, so it refuses before a branch is made), and unless the branch has none
 *    of the rebuild group yet (else it would test nothing). Every write below goes to that
 *    branch and nowhere else; the parent is only ever copied. A new branch that fails the
 *    name, parent or default/protected check is named with its id and left for a person
 *    to delete. One whose connection string can't be read, or isn't the new endpoint's,
 *    is deleted at once; one that fails the host or rebuild-group check is deleted at the
 *    end (unless --keep).
 * 3. Loads rebuild-fixtures.sql (--fixtures) and rebuild-fixtures-overlap.sql (--overlap).
 *    Both are written for redesign-base, so they are refused with another --parent.
 * 4. Runs pre-rebuild-fix.ts, which exports and removes the old payment rows that pay for
 *    a booking that is gone: 0087 carries them nowhere, and its V4 checks refuse.
 *    --orphan-payments is passed on to it; it refuses, and so does the rehearsal, when
 *    there are such rows and it wasn't given. Its export goes where step 9's does.
 * 5. Runs the migration runner on it with --url-env REHEARSAL_DATABASE_URL, through 0087
 *    only, and checks that 0087 was recorded.
 * 6. Prints rebuild-report.sql, then cutover-checks-0087.sql: what the migrations after the
 *    rebuild drop or rewrite without asking, counted while it is still there.
 * 7. With --fixtures, runs rebuild-fixtures-expect.sql, which RAISEs on the first outcome
 *    that isn't what the fixtures must produce (SCHEMA §11).
 * 8. Runs after-rebuild.ts with --no-stripe: every query it makes at 0087, and no call to
 *    Stripe. Its real run against Stripe is the night's.
 * 9. Runs pre-drop-fix.ts, which exports and clears what 0088's, 0100's and 0102's guards
 *    refuse on. --inactive-logins and --delete-reviews are passed on to it; it refuses,
 *    and so does the rehearsal, when one is needed and wasn't given. Its export goes to a
 *    temporary folder that is removed at the end, or to --fix-out, where it is kept (to
 *    read what the fix would clear on a copy of production: it holds personal details).
 * 10. Runs the runner again for the rest (0088 drops the legacy tables steps 6 to 8 read),
 *    and checks that the journal's last migration was recorded.
 * 11. Fills every trip's stored figures with trip-figures.ts, then runs it with --check,
 *    which must end "All current." Then prints cutover-checks-0107.sql: who the first
 *    scheduled runs would write to, what the first owner-payouts run would pull back, and
 *    the boats the new rules refuse.
 * 12. Deletes the branch unless --keep, by the id it was created with, and checks it is
 *    gone. If the delete fails, the last lines say the branch was not deleted, never
 *    "Rehearsal passed."
 *
 * Each step prints how long it took: 0087's time on a copy of production sets the length
 * of the maintenance window. It exits non-zero on any failure, and with --overlap when
 * the rebuild did not RAISE on the overlap (it stops after step 5 then). `--report` runs
 * the report on a session that can't write, against the database the named variable
 * points at (a kept rehearsal, or prod at cutover). `--checks` does the same with
 * the cutover checks: the 0087 file where the rebuild's log is still there, the 0107 file
 * where the whole chain has run, and a refusal anywhere else.
 *
 * A branch made from production holds real customer data: don't --keep it longer than
 * the read-through needs.
 *
 * The URLs carry passwords, so only hosts are printed.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { config } from "dotenv";
import { Client, type ClientConfig } from "pg";

import { Refusal, directHost, sameEndpoint } from "./target.rules";

config({ path: ".env.local", quiet: true });

const PROJECT_ID = "plain-base-30929906";
/** The frozen copy of dev at 0083 the fixtures are written for. */
const DEFAULT_PARENT = "redesign-base";
const SCRIPTS = "./database/scripts";
const JOURNAL = "./database/migrations/meta/_journal.json";
/** The rebuild group's first and last migrations. */
const REBUILD_FIRST = 84;
const REBUILD_LAST = 87;
const URL_ENV = "REHEARSAL_DATABASE_URL";
/** The RAISE that 0087's calendar step throws for two trips on one boat at once. */
const OVERLAP_RAISE = /R12 true overlaps/;

// ---------------------------------------------------------------------------------------
// Hosts and connections (target.rules.ts, as the migration runner reads them)

function parseUrl(value: string, name: string): URL {
  try {
    return new URL(value);
  } catch {
    throw new Refusal(`${name} is not a valid URL.`);
  }
}

/** The direct host, with Neon's sslmode and channel_binding said in pg's terms. */
function clientConfig(connectionString: string, readOnly: boolean): ClientConfig {
  const url = parseUrl(connectionString, "The connection string");
  url.hostname = directHost(url.hostname);
  const sslmode = url.searchParams.get("sslmode");
  const channelBinding = url.searchParams.get("channel_binding");
  url.searchParams.delete("sslmode");
  url.searchParams.delete("channel_binding");
  return {
    connectionString: url.toString(),
    ssl: sslmode != null && sslmode !== "disable",
    enableChannelBinding: channelBinding === "require" || channelBinding === "prefer",
    options: readOnly ? "-c default_transaction_read_only=on" : undefined,
  };
}

/**
 * A rehearsal never runs where the app or prod points. With PROD_DATABASE_URL unset the
 * prod host can't be ruled out, so it refuses then too (`main()` checks that before a Neon
 * branch is made).
 */
function assertThrowaway(connectionString: string) {
  assertProdKnown();
  const host = parseUrl(connectionString, "The branch connection string").hostname;
  for (const name of ["PROD_DATABASE_URL", "DATABASE_URL"]) {
    const other = process.env[name];
    if (other && sameEndpoint(host, parseUrl(other, name).hostname)) {
      throw new Refusal(`The rehearsal branch resolves to ${name}'s database.`);
    }
  }
}

function assertProdKnown() {
  if (!process.env.PROD_DATABASE_URL) {
    throw new Refusal("PROD_DATABASE_URL is not set, so the prod host can't be ruled out.");
  }
}

// ---------------------------------------------------------------------------------------
// The neon CLI

function neon(args: string[]): string {
  return execFileSync("neon", [...args, "--project-id", PROJECT_ID], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

type NeonBranch = {
  id: string;
  name: string;
  parent_id?: string | null;
  default?: boolean;
  protected?: boolean;
};

/** Said when a new branch fails a check and is not deleted. */
const LEFT =
  "is still in the project: look at it and delete it by hand (neon branches delete <id>). " +
  "Made from a copy of production, it holds customer data.";

/** The child this run made. Everything is addressed by its id, never by a name. */
type Throwaway = { id: string; name: string; connectionString: string };

function listBranches(): NeonBranch[] {
  return JSON.parse(neon(["branches", "list", "--output", "json"])) as NeonBranch[];
}

/**
 * Makes the child and proves it is this run's own before anything is written to it: the
 * name was free, the branch wasn't there before, its parent is the one asked for, it is
 * neither the default branch nor a protected one, and the connection string the CLI gives
 * for its id is the endpoint the create made. A branch that fails one of the first checks
 * is left as it is, and named with its id so a person can look and delete it: nothing here
 * deletes or writes to a branch it can't show it made. Once those checks pass the branch
 * is this run's, so a failure to read its connection string deletes it.
 */
function createThrowaway(name: string, parentName: string): Throwaway {
  const before = listBranches();
  const parent = before.find((branch) => branch.name === parentName || branch.id === parentName);
  if (!parent) throw new Refusal(`No branch is named ${parentName}.`);
  if (before.some((branch) => branch.name === name || branch.id === name)) {
    throw new Refusal(
      `A branch named ${name} exists already. The rehearsal writes only to a branch it creates.`
    );
  }

  const created = JSON.parse(
    neon(["branches", "create", "--name", name, "--parent", parent.id, "--output", "json"])
  ) as { endpoints?: { host?: string }[] };

  const mine = listBranches().filter((branch) => branch.name === name);
  const [branch] = mine;
  if (mine.length !== 1 || before.some((old) => old.id === branch.id)) {
    const ids = mine.map((b) => b.id).join(", ") || "none listed";
    throw new Refusal(
      `Can't tell which branch named ${name} this run made (ids: ${ids}). Nothing was written. ` +
        `A branch was created and ${LEFT}`
    );
  }
  const left = `Branch ${name} (${branch.id}) was created and ${LEFT}`;
  if (branch.parent_id !== parent.id) {
    throw new Refusal(`${name}'s parent isn't ${parentName}. Nothing was written. ${left}`);
  }
  if (branch.default || branch.protected) {
    throw new Refusal(`${name} is a default or protected branch. Nothing was written. ${left}`);
  }

  let connectionString: string;
  try {
    connectionString = neon(["connection-string", branch.id]);
  } catch {
    // The CLI's own message is dropped: it could carry the connection string.
    console.error(`Couldn't read ${name}'s connection string. Nothing was written to it.`);
    deleteThrowaway({ id: branch.id, name });
    throw new Refusal(`The neon CLI gave no connection string for ${name} (${branch.id}).`);
  }
  const host = parseUrl(connectionString, "The branch connection string").hostname;
  const endpoints = (created.endpoints ?? []).flatMap((e) => (e.host ? [e.host] : []));
  if (endpoints.length === 0 || !endpoints.some((endpoint) => sameEndpoint(endpoint, host))) {
    deleteThrowaway({ id: branch.id, name });
    throw new Refusal(`The connection string isn't for the endpoint made with ${name}.`);
  }
  return { id: branch.id, name, connectionString };
}

/** Deletes the child by its id, and checks the project no longer lists it. */
function deleteThrowaway(branch: { id: string; name: string }) {
  neon(["branches", "delete", branch.id]);
  if (listBranches().some((other) => other.id === branch.id)) {
    throw new Error(`Branch ${branch.name} (${branch.id}) is still listed after the delete.`);
  }
  console.log(`Deleted branch ${branch.name} (${branch.id}). The project no longer lists it.`);
}

// ---------------------------------------------------------------------------------------
// Steps

/** A migration's folderMillis, which drizzle records as its created_at. */
type JournalEntry = { idx: number; when: number; tag: string };

function journalEntries(): JournalEntry[] {
  return (JSON.parse(readFileSync(JOURNAL, "utf8")) as { entries: JournalEntry[] }).entries;
}

function journalEntry(idx: number): JournalEntry {
  const entry = journalEntries().find((e) => e.idx === idx);
  if (!entry) throw new Error(`Migration ${idx} isn't in the journal.`);
  return entry;
}

function migrationMillis(idx: number): number {
  return journalEntry(idx).when;
}

/** The created_at of every migration the branch has recorded. */
async function appliedMillis(connectionString: string): Promise<number[]> {
  const client = new Client(clientConfig(connectionString, true));
  await client.connect();
  try {
    const { rows } = await client.query<{ created_at: string }>(
      "SELECT created_at FROM drizzle.__drizzle_migrations"
    );
    return rows.map((row) => Number(row.created_at));
  } finally {
    await client.end();
  }
}

/** The parent must be before the rebuild group, or the runner would apply nothing and pass. */
async function assertBeforeRebuild(connectionString: string, parent: string) {
  const first = migrationMillis(REBUILD_FIRST);
  if ((await appliedMillis(connectionString)).some((millis) => millis >= first)) {
    throw new Refusal(
      `The branch already has migrations from ${REBUILD_FIRST} on. Was ${parent} migrated?`
    );
  }
}

async function assertApplied(connectionString: string, idx: number) {
  if (!(await appliedMillis(connectionString)).includes(migrationMillis(idx))) {
    throw new Error(`The runner finished, but migration ${idx} isn't recorded.`);
  }
}

async function loadFixtures(connectionString: string, file: string) {
  const client = new Client(clientConfig(connectionString, false));
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query(readFileSync(`${SCRIPTS}/${file}`, "utf8"));
    await client.query("COMMIT");
    console.log(`Loaded ${file}.`);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

/** What the fixtures must produce. The file RAISEs on the first miss; it writes nothing that's kept. */
async function checkFixtureOutcomes(connectionString: string) {
  const client = new Client(clientConfig(connectionString, false));
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query(readFileSync(`${SCRIPTS}/rebuild-fixtures-expect.sql`, "utf8"));
    console.log("\nThe fixtures came out as SCHEMA §11 says.");
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    await client.end();
  }
}

/**
 * One of the scripts here, run on the branch. Its output is echoed once it ends; the result
 * says how it ended.
 */
function runScript(
  connectionString: string,
  script: string,
  args: string[] = []
): { ok: boolean; output: string } {
  const result = spawnSync("npx", ["tsx", `${SCRIPTS}/${script}`, "--url-env", URL_ENV, ...args], {
    env: { ...process.env, [URL_ENV]: connectionString },
    encoding: "utf8",
  });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  process.stdout.write(output);
  return { ok: result.status === 0, output };
}

/** The runner on the branch, through the tag given or to the end. */
function runMigrations(connectionString: string, through?: string) {
  return runScript(
    connectionString,
    "migrate.ts",
    through === undefined ? [] : ["--through", through]
  );
}

type Section = { title: string; sql: string };

const REPORT = "rebuild-report.sql";
/** What the later migrations drop or rewrite without asking: read between 0087 and 0088. */
const CHECKS_AT_REBUILD = "cutover-checks-0087.sql";
/** Who the first scheduled runs reach, and what the new rules refuse: read at the journal's end. */
const CHECKS_AT_END = "cutover-checks-0107.sql";

/** One of the read-only SQL files here, one section per `-- # <title>` line. */
function reportSections(file: string): Section[] {
  const text = readFileSync(`${SCRIPTS}/${file}`, "utf8");
  return text
    .split(/^-- # /m)
    .slice(1)
    .map((chunk) => {
      const [title, ...rest] = chunk.split("\n");
      return { title: title.trim(), sql: rest.join("\n").trim() };
    })
    .filter((section) => section.sql !== "");
}

function formatCell(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function printTable(rows: Record<string, unknown>[], columns: string[]) {
  if (rows.length === 0) {
    console.log("  (none)");
    return;
  }
  const cells = rows.map((row) => columns.map((column) => formatCell(row[column])));
  const widths = columns.map((column, i) =>
    Math.max(column.length, ...cells.map((row) => row[i].length))
  );
  const line = (values: string[]) =>
    `  ${values.map((v, i) => v.padEnd(widths[i])).join("  ")}`.trimEnd();
  console.log(line(columns));
  console.log(line(widths.map((w) => "-".repeat(w))));
  for (const row of cells) console.log(line(row));
}

/** Prints every section of the file, on a session that can't write. */
async function printReport(connectionString: string, file: string = REPORT) {
  const client = new Client(clientConfig(connectionString, true));
  await client.connect();
  try {
    for (const { title, sql } of reportSections(file)) {
      const result = await client.query(sql);
      console.log(`\n${title}`);
      printTable(
        result.rows,
        result.fields.map((field) => field.name)
      );
    }
  } finally {
    await client.end();
  }
}

/**
 * Which checks fit where the database stands: the 0087 file while the rebuild's log is
 * there, the 0107 file once the journal's last migration is recorded.
 */
async function checksFor(connectionString: string): Promise<string> {
  const client = new Client(clientConfig(connectionString, true));
  await client.connect();
  let hasLog: boolean;
  try {
    const { rows } = await client.query<{ log: boolean }>(
      "SELECT to_regclass('rebuild_log') IS NOT NULL AS log"
    );
    hasLog = rows[0].log;
  } finally {
    await client.end();
  }
  if (hasLog) return CHECKS_AT_REBUILD;
  const last = journalEntries().at(-1);
  if (last && (await appliedMillis(connectionString)).includes(last.when)) return CHECKS_AT_END;
  throw new Refusal(
    "The checks read the database at 0087 (the rebuild's log still there) or at the journal's " +
      "end. This one is at neither."
  );
}

// ---------------------------------------------------------------------------------------

/** A step of the night, with how long it took. */
async function timed<T>(title: string, work: () => T | Promise<T>): Promise<T> {
  console.log(`\n== ${title}`);
  const started = Date.now();
  try {
    return await work();
  } finally {
    console.log(`   (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  }
}

/** The steps passed but the delete didn't: the exit code is non-zero, and the last line says why. */
const LEFT_AFTER_PASS = "The steps passed, but the run did NOT finish clean:";

type Options = {
  fixtures: boolean;
  overlap: boolean;
  keep: boolean;
  name: string;
  parent: string;
  orphanPayments: string | undefined;
  inactiveLogins: string | undefined;
  deleteReviews: boolean;
  fixOut: string | undefined;
};

/** The pre-rebuild fix's flags: the decision passed on, and where its export goes. */
function preRebuildFixArgs(options: Options, out: string): string[] {
  return [
    "--out",
    out,
    ...(options.orphanPayments === undefined
      ? []
      : [`--orphan-payments=${options.orphanPayments}`]),
  ];
}

/** The pre-drop fix's flags: the two decisions passed on, and where its export goes. */
function fixArgs(options: Options, out: string): string[] {
  return [
    "--out",
    out,
    ...(options.inactiveLogins === undefined
      ? []
      : [`--inactive-logins=${options.inactiveLogins}`]),
    ...(options.deleteReviews ? ["--delete-reviews"] : []),
  ];
}

async function rehearse(options: Options) {
  const { name, parent } = options;
  if (parent !== DEFAULT_PARENT && (options.fixtures || options.overlap)) {
    throw new Refusal(
      `The fixtures are written for ${DEFAULT_PARENT}; leave them out with --parent.`
    );
  }
  console.log(`Creating branch ${name} from ${parent}`);
  const branch = createThrowaway(name, parent);
  // The two fixes' exports: kept only where --fix-out says.
  const scratch =
    options.fixOut === undefined ? mkdtempSync(join(tmpdir(), "kos-rehearse-")) : null;
  const fixOut = resolve(options.fixOut ?? scratch ?? "");
  let failed = true;
  try {
    const { connectionString } = branch;
    assertThrowaway(connectionString);
    console.log(`Rehearsing on ${directHost(parseUrl(connectionString, name).hostname)}`);
    await assertBeforeRebuild(connectionString, parent);
    if (options.fixtures) await loadFixtures(connectionString, "rebuild-fixtures.sql");
    if (options.overlap) await loadFixtures(connectionString, "rebuild-fixtures-overlap.sql");

    // On the old tables, last before the rebuild, as on the night: 0087 carries a payment
    // by its booking, so one whose booking is gone stops the whole group at V4.
    await timed("The pre-rebuild fix", () => {
      if (!runScript(connectionString, "pre-rebuild-fix.ts", preRebuildFixArgs(options, fixOut)).ok)
        throw new Error("The pre-rebuild fix failed or refused.");
    });

    // Through the rebuild group only: the report, the fixture checks and after-rebuild
    // read the legacy tables and the log, which 0088 drops.
    const rebuildTag = journalEntry(REBUILD_LAST).tag;
    const { ok, output } = await timed(`Migrations through ${rebuildTag}`, () =>
      runMigrations(connectionString, rebuildTag)
    );
    if (options.overlap) {
      if (ok) throw new Error("The overlap fixture was migrated. The rebuild must RAISE on it.");
      if (!OVERLAP_RAISE.test(output))
        throw new Error("The rebuild failed, but not on the overlap.");
      console.log("The rebuild refused the overlap, as it must.");
    } else {
      if (!ok) throw new Error("The rebuild failed.");
      await assertApplied(connectionString, REBUILD_LAST);
      await timed("The rebuild report", () => printReport(connectionString));
      await timed("The checks at 0087", () => printReport(connectionString, CHECKS_AT_REBUILD));
      if (options.fixtures) await checkFixtureOutcomes(connectionString);

      const last = journalEntries().at(-1);
      if (last && last.idx > REBUILD_LAST) {
        await timed("After the rebuild, without Stripe", () => {
          if (!runScript(connectionString, "after-rebuild.ts", ["--no-stripe"]).ok)
            throw new Error("after-rebuild.ts failed at 0087.");
        });

        await timed("The pre-drop fix", () => {
          if (!runScript(connectionString, "pre-drop-fix.ts", fixArgs(options, fixOut)).ok)
            throw new Error("The pre-drop fix failed or refused.");
        });

        await timed(`The migrations after the rebuild, through ${last.tag}`, () => {
          if (!runMigrations(connectionString).ok)
            throw new Error("The migrations after the rebuild failed.");
        });
        await assertApplied(connectionString, last.idx);

        // The one place the fill meets migrated money (split refunds, disputes, legacy
        // payouts) before prod.
        await timed("Trip figures: the fill", () => {
          if (!runScript(connectionString, "trip-figures.ts").ok)
            throw new Error("Filling the trip figures failed.");
        });
        await timed("Trip figures: the check", () => {
          if (!runScript(connectionString, "trip-figures.ts", ["--check"]).ok)
            throw new Error("The trip figures aren't current after the fill.");
        });
        await timed("The checks at the end", () => printReport(connectionString, CHECKS_AT_END));
      }
    }
    failed = false;
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    console.log("");
    let left = false;
    try {
      if (options.keep) console.log(`Kept branch ${name} (${branch.id}).`);
      else deleteThrowaway(branch);
    } catch (error) {
      left = true;
      throw error;
    } finally {
      console.log(failed ? "Rehearsal FAILED." : left ? LEFT_AFTER_PASS : "Rehearsal passed.");
      if (left) console.log(`Branch ${name} (${branch.id}) was NOT deleted. Delete it by hand.`);
    }
  }
}

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      fixtures: { type: "boolean", default: false },
      overlap: { type: "boolean", default: false },
      keep: { type: "boolean", default: false },
      name: { type: "string" },
      parent: { type: "string", default: DEFAULT_PARENT },
      "orphan-payments": { type: "string" },
      "inactive-logins": { type: "string" },
      "delete-reviews": { type: "boolean", default: false },
      "fix-out": { type: "string" },
      report: { type: "string" },
      checks: { type: "string" },
    },
  });

  if (values.checks !== undefined) {
    const connectionString = process.env[values.checks];
    if (!connectionString) throw new Refusal(`${values.checks} is not set.`);
    const file = await checksFor(connectionString);
    console.log(
      `${file} on ${directHost(parseUrl(connectionString, values.checks).hostname)} (${values.checks})`
    );
    return printReport(connectionString, file);
  }

  if (values.report !== undefined) {
    const connectionString = process.env[values.report];
    if (!connectionString) throw new Refusal(`${values.report} is not set.`);
    console.log(
      `Report on ${directHost(parseUrl(connectionString, values.report).hostname)} (${values.report})`
    );
    return printReport(connectionString);
  }

  assertProdKnown();
  const name = values.name ?? `rh-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`;
  await rehearse({
    fixtures: values.fixtures,
    overlap: values.overlap,
    keep: values.keep,
    name,
    parent: values.parent,
    orphanPayments: values["orphan-payments"],
    inactiveLogins: values["inactive-logins"],
    deleteReviews: values["delete-reviews"],
    fixOut: values["fix-out"],
  });
}

main().catch((error) => {
  console.error(
    error instanceof Refusal
      ? `Refused: ${error.message}`
      : error instanceof Error
        ? error.message
        : error
  );
  process.exitCode = 1;
});
