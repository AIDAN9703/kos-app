#!/usr/bin/env tsx
/**
 * Rehearses the rebuild group (0084–0087), then the migrations after it (0088 on), on a
 * throwaway Neon branch (SCHEMA §11).
 *
 *   npm run db:rehearse -- [--fixtures] [--overlap] [--keep] [--name <branch>]
 *   npm run db:rehearse -- --report <ENV_NAME>        print rebuild-report.sql, nothing else
 *
 * 1. Creates the branch (rh-<timestamp>, or --name) from redesign-base, which is never
 *    migrated, and reads its connection string from the neon CLI.
 * 2. Refuses unless its host differs from PROD_DATABASE_URL's and DATABASE_URL's, and
 *    unless the branch has none of the rebuild group yet (else it would test nothing).
 * 3. Loads rebuild-fixtures.sql (--fixtures) and rebuild-fixtures-overlap.sql (--overlap).
 * 4. Runs the migration runner on it with --url-env REHEARSAL_DATABASE_URL, through 0087
 *    only, and checks that 0087 was recorded.
 * 5. Prints rebuild-report.sql.
 * 6. With --fixtures, runs rebuild-fixtures-expect.sql, which RAISEs on the first outcome
 *    that isn't what the fixtures must produce (SCHEMA §11).
 * 7. Runs the runner again for the rest (0088 drops the legacy tables steps 5 and 6 read),
 *    and checks that the journal's last migration was recorded.
 * 8. Fills every trip's stored figures with trip-figures.ts, then runs it with --check.
 * 9. Deletes the branch unless --keep.
 *
 * It exits non-zero on any failure, and with --overlap when the rebuild did not RAISE on
 * the overlap. `--report` runs the report on a session that can't write, against the
 * database the named variable points at (a kept rehearsal, redesign, or prod at cutover).
 *
 * The URLs carry passwords, so only hosts are printed.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { config } from "dotenv";
import { Client, type ClientConfig } from "pg";

config({ path: ".env.local", quiet: true });

const PROJECT_ID = "plain-base-30929906";
const PARENT_BRANCH = "redesign-base";
const SCRIPTS = "./database/scripts";
const JOURNAL = "./database/migrations/meta/_journal.json";
/** The rebuild group's first and last migrations. */
const REBUILD_FIRST = 84;
const REBUILD_LAST = 87;
const URL_ENV = "REHEARSAL_DATABASE_URL";
const NEON_DOMAIN = ".neon.tech";
/** The RAISE that 0087's calendar step throws for two trips on one boat at once. */
const OVERLAP_RAISE = /R12 true overlaps/;

class Refusal extends Error {}

// ---------------------------------------------------------------------------------------
// Hosts and connections (as the migration runner reads them)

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

/** A rehearsal never runs where the app or prod points. */
function assertThrowaway(connectionString: string) {
  const host = parseUrl(connectionString, "The branch connection string").hostname;
  for (const name of ["PROD_DATABASE_URL", "DATABASE_URL"]) {
    const other = process.env[name];
    if (other && sameEndpoint(host, parseUrl(other, name).hostname)) {
      throw new Refusal(`The rehearsal branch resolves to ${name}'s database.`);
    }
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

function createBranch(name: string) {
  neon(["branches", "create", "--name", name, "--parent", PARENT_BRANCH, "--output", "json"]);
}

function connectionStringOf(name: string): string {
  return neon(["connection-string", name]);
}

function deleteBranch(name: string) {
  neon(["branches", "delete", name]);
  console.log(`Deleted branch ${name}.`);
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
async function assertBeforeRebuild(connectionString: string) {
  const first = migrationMillis(REBUILD_FIRST);
  if ((await appliedMillis(connectionString)).some((millis) => millis >= first)) {
    throw new Refusal(
      `The branch already has migrations from ${REBUILD_FIRST} on. Was ${PARENT_BRANCH} migrated?`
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

/** rebuild-report.sql, one section per `-- # <title>` line. */
function reportSections(): Section[] {
  const text = readFileSync(`${SCRIPTS}/rebuild-report.sql`, "utf8");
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

async function printReport(connectionString: string) {
  const client = new Client(clientConfig(connectionString, true));
  await client.connect();
  try {
    for (const { title, sql } of reportSections()) {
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

// ---------------------------------------------------------------------------------------

async function rehearse(options: {
  fixtures: boolean;
  overlap: boolean;
  keep: boolean;
  name: string;
}) {
  const { name } = options;
  console.log(`Creating branch ${name} from ${PARENT_BRANCH}`);
  createBranch(name);
  let failed = true;
  try {
    const connectionString = connectionStringOf(name);
    assertThrowaway(connectionString);
    console.log(`Rehearsing on ${directHost(parseUrl(connectionString, name).hostname)}`);
    await assertBeforeRebuild(connectionString);
    if (options.fixtures) await loadFixtures(connectionString, "rebuild-fixtures.sql");
    if (options.overlap) await loadFixtures(connectionString, "rebuild-fixtures-overlap.sql");

    // Through the rebuild group only: the report and the fixture checks read the legacy
    // tables, which 0088 drops.
    const { ok, output } = runMigrations(connectionString, journalEntry(REBUILD_LAST).tag);
    if (options.overlap) {
      if (ok) throw new Error("The overlap fixture was migrated. The rebuild must RAISE on it.");
      if (!OVERLAP_RAISE.test(output))
        throw new Error("The rebuild failed, but not on the overlap.");
      console.log("The rebuild refused the overlap, as it must.");
    } else {
      if (!ok) throw new Error("The rebuild failed.");
      await assertApplied(connectionString, REBUILD_LAST);
      await printReport(connectionString);
      if (options.fixtures) await checkFixtureOutcomes(connectionString);

      const last = journalEntries().at(-1);
      if (last && last.idx > REBUILD_LAST) {
        console.log(`\nThe migrations after the rebuild, through ${last.tag}:`);
        if (!runMigrations(connectionString).ok)
          throw new Error("The migrations after the rebuild failed.");
        await assertApplied(connectionString, last.idx);

        // The one place the fill meets migrated money (split refunds, disputes, legacy
        // payouts) before prod.
        console.log("\nTrip figures:");
        if (!runScript(connectionString, "trip-figures.ts").ok)
          throw new Error("Filling the trip figures failed.");
        if (!runScript(connectionString, "trip-figures.ts", ["--check"]).ok)
          throw new Error("The trip figures aren't current after the fill.");
      }
    }
    failed = false;
  } finally {
    if (options.keep) console.log(`Kept branch ${name}.`);
    else deleteBranch(name);
    console.log(failed ? "Rehearsal FAILED." : "Rehearsal passed.");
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
      report: { type: "string" },
    },
  });

  if (values.report !== undefined) {
    const connectionString = process.env[values.report];
    if (!connectionString) throw new Refusal(`${values.report} is not set.`);
    console.log(
      `Report on ${directHost(parseUrl(connectionString, values.report).hostname)} (${values.report})`
    );
    return printReport(connectionString);
  }

  const name = values.name ?? `rh-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`;
  await rehearse({ fixtures: values.fixtures, overlap: values.overlap, keep: values.keep, name });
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
