#!/usr/bin/env tsx
/**
 * Applies pending migrations, one transaction per file (ARCHITECTURE 12.1).
 *
 *   npm run db:migrate:dev                                   DATABASE_URL; never the prod host
 *   npm run db:migrate:prod -- --confirm-prod=<prod host>    PROD_DATABASE_URL, from clean-branch
 *   npx tsx database/scripts/migrate.ts --url-env <NAME>     another env var (rehearsals)
 *
 * `--through <tag>` (any target) stops after that file, e.g. `--through 0087_rebuild-data`
 * to run the rebuild group and hold back everything after it (0088 and 0089, release B,
 * SCHEMA §13). It refuses a stop inside a tx-group. It also refuses a run that would apply
 * the drop-legacy group (0088) on the way, unless `--include-drop` says that's meant: a
 * later tag would otherwise run the drop before release B has made its pre-drop branch.
 *
 * dev uses DATABASE_URL_UNPOOLED when it is set, and refuses if it names another database
 * than DATABASE_URL. Hosts are compared by Neon endpoint, so no spelling of the prod host
 * gets past the guards.
 *
 * What is pending, the statement split and the hashes are drizzle's own: a file is
 * pending when its journal time is later than the newest row in
 * drizzle.__drizzle_migrations. Each pending file runs in its own transaction, so a file
 * can use an enum value an earlier one added. Consecutive pending files whose first line
 * is `-- kos:tx-group <name>` run as one transaction instead: all of them land, or none.
 * The marker anywhere else is refused, and so is a run that would finish a group already
 * partly applied, unless `--continue-group` says that's meant.
 *
 * It prints the host only, never the URL: the URL carries the password.
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { config } from "dotenv";
import { readMigrationFiles, type MigrationMeta } from "drizzle-orm/migrator";
import { Client, type ClientConfig } from "pg";

config({ path: ".env.local", quiet: true });

const MIGRATIONS_FOLDER = "./database/migrations";
const PROD_BRANCH = "clean-branch";
const TX_GROUP_HEADER = /^-- kos:tx-group (\S+)$/;
// 0088's group. On prod it is release B, after its pre-drop branch (SCHEMA §13).
const DROP_GROUP = "drop-legacy";
const NEON_DOMAIN = ".neon.tech";

type MigrationFile = MigrationMeta & { tag: string; txGroup: string | null };
type Batch = { txGroup: string | null; files: MigrationFile[] };
type Target = { label: string; url: URL; host: string };
type Cli = {
  target: Target;
  continueGroup: boolean;
  through: string | undefined;
  includeDrop: boolean;
};

class Refusal extends Error {}

/**
 * The direct host, without Neon's PgBouncer, as Neon advises for migrations. Lower case
 * and without a trailing dot, since a postgres URL keeps the host as it was typed.
 */
function directHost(hostname: string): string {
  const [first, ...rest] = hostname.toLowerCase().replace(/\.$/, "").split(".");
  return [first.replace(/-pooler$/, ""), ...rest].join(".");
}

/**
 * Whether two hosts reach the same database. Neon routes by the endpoint id in the first
 * label, so `ep-x-pooler.us-east-1.aws.neon.tech` and `ep-x.c-2.us-east-1.aws.neon.tech`
 * are one endpoint. Any other host is compared whole.
 */
function sameEndpoint(a: string, b: string): boolean {
  const [hostA, hostB] = [directHost(a), directHost(b)];
  if (hostA.endsWith(NEON_DOMAIN) && hostB.endsWith(NEON_DOMAIN)) {
    return hostA.split(".")[0] === hostB.split(".")[0];
  }
  return hostA === hostB;
}

function directUrl(connectionString: string, envName: string): URL {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Refusal(`${envName} is not a valid URL.`);
  }
  url.hostname = directHost(url.hostname);
  return url;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Refusal(`${name} is not set.`);
  return value;
}

function prodHost(): string | null {
  const prod = process.env.PROD_DATABASE_URL;
  return prod ? directUrl(prod, "PROD_DATABASE_URL").hostname : null;
}

function gitBranch(): string {
  return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" }).trim();
}

/**
 * The prod host needs its host typed back and the release branch checked out. The
 * refusals don't print the host, so confirming stays a deliberate step.
 */
function assertProdConfirmed(host: string, confirmProd: string | undefined, envName: string) {
  if (confirmProd === undefined) {
    throw new Refusal(
      `${envName} is the prod database. Pass --confirm-prod=<prod host> to migrate it.`
    );
  }
  if (!sameEndpoint(confirmProd.trim(), host)) {
    throw new Refusal("--confirm-prod doesn't match PROD_DATABASE_URL's host.");
  }
  const branch = gitBranch();
  if (branch !== PROD_BRANCH) {
    throw new Refusal(`Prod is migrated from ${PROD_BRANCH} only (this is ${branch}).`);
  }
}

function readCli(argv: string[]): Cli {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      "confirm-prod": { type: "string" },
      "url-env": { type: "string" },
      "continue-group": { type: "boolean", default: false },
      through: { type: "string" },
      "include-drop": { type: "boolean", default: false },
    },
    allowPositionals: true,
  });
  if (values["include-drop"] && values.through === undefined) {
    throw new Refusal("--include-drop goes with --through. A run without --through applies all.");
  }
  return {
    target: resolveTarget(positionals, values["url-env"], values["confirm-prod"]),
    continueGroup: values["continue-group"],
    through: values.through,
    includeDrop: values["include-drop"],
  };
}

/**
 * The pending files up to and including `through`. A tag that names no file is refused, and
 * so is one inside a tx-group, which would land part of the group. A tag already applied
 * leaves nothing to apply. A run that would apply the drop-legacy group is refused unless
 * `includeDrop`: `--through` holds files back, and a later tag (a hotfix in the week before
 * release B) would otherwise run the drop on the way.
 */
function pendingThrough(
  files: MigrationFile[],
  pending: MigrationFile[],
  through: string,
  includeDrop: boolean
): MigrationFile[] {
  if (!files.some((file) => file.tag === through))
    throw new Refusal(`--through: no migration is named ${through}.`);
  const end = pending.findIndex((file) => file.tag === through);
  if (end === -1) return [];
  const [last, next] = [pending[end], pending[end + 1]];
  if (last.txGroup && next?.txGroup === last.txGroup) {
    throw new Refusal(
      `--through ${through} stops inside tx-group ${last.txGroup}, which lands whole.`
    );
  }
  const selected = pending.slice(0, end + 1);
  const drop = selected.find((file) => file.txGroup === DROP_GROUP);
  if (drop && !includeDrop) {
    throw new Refusal(
      `--through ${through} would apply ${drop.tag}, which drops the legacy tables. ` +
        "That is release B (SCHEMA §13): make its pre-drop branch first, then pass --include-drop."
    );
  }
  return selected;
}

function resolveTarget(
  positionals: string[],
  urlEnv: string | undefined,
  confirmProd: string | undefined
): Target {
  const prod = prodHost();
  const isProd = (host: string) => prod != null && sameEndpoint(host, prod);

  if (urlEnv !== undefined) {
    if (positionals.length > 0)
      throw new Refusal("Pass a target (dev, prod) or --url-env, not both.");
    const url = directUrl(requireEnv(urlEnv), urlEnv);
    if (isProd(url.hostname)) assertProdConfirmed(url.hostname, confirmProd, urlEnv);
    return { label: urlEnv, url, host: url.hostname };
  }

  const [target = "dev", ...extra] = positionals;
  if (extra.length > 0) throw new Refusal(`Unexpected arguments: ${extra.join(" ")}`);

  if (target === "dev") {
    const databaseUrl = directUrl(requireEnv("DATABASE_URL"), "DATABASE_URL");
    const unpooledEnv = process.env.DATABASE_URL_UNPOOLED;
    const unpooled = unpooledEnv ? directUrl(unpooledEnv, "DATABASE_URL_UNPOOLED") : null;
    if (isProd(databaseUrl.hostname)) {
      throw new Refusal("DATABASE_URL points at the prod host. dev never migrates prod.");
    }
    // The app and the tests use DATABASE_URL, so a stale UNPOOLED would migrate another branch.
    if (unpooled && !sameEndpoint(unpooled.hostname, databaseUrl.hostname)) {
      throw new Refusal("DATABASE_URL_UNPOOLED and DATABASE_URL point at different databases.");
    }
    const url = unpooled ?? databaseUrl;
    return { label: "dev", url, host: url.hostname };
  }

  if (target === "prod") {
    if (!prod) throw new Refusal("PROD_DATABASE_URL is not set.");
    assertProdConfirmed(prod, confirmProd, "PROD_DATABASE_URL");
    return {
      label: "prod",
      url: directUrl(requireEnv("PROD_DATABASE_URL"), "PROD_DATABASE_URL"),
      host: prod,
    };
  }

  throw new Refusal(`Unknown target "${target}". Use dev, prod or --url-env <NAME>.`);
}

/** Neon's sslmode and channel_binding, said in pg's terms (as database/client.ts does). */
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

/**
 * A file's tx-group, from its first line. A mistyped header, or one below line 1 (under
 * the comment `drizzle-kit generate --custom` writes there), would quietly split a group
 * into separate transactions, so the marker anywhere but a well-formed line 1 stops the run.
 */
function txGroupOf(sql: string[], tag: string): string | null {
  const text = sql.join("");
  const mentions = text.match(/kos:tx-group/gi)?.length ?? 0;
  if (mentions === 0) return null;
  const firstLine = text.split("\n", 1)[0].trim();
  if (/^--\s*kos:tx-group\b/i.test(firstLine)) {
    const match = TX_GROUP_HEADER.exec(firstLine);
    if (!match)
      throw new Error(`${tag}: malformed header "${firstLine}". Use "-- kos:tx-group <name>".`);
    if (mentions === 1) return match[1];
  }
  throw new Error(`${tag}: kos:tx-group must be the first line, and only there.`);
}

function readMigrations(): MigrationFile[] {
  const migrations = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER });
  const journal = JSON.parse(readFileSync(`${MIGRATIONS_FOLDER}/meta/_journal.json`, "utf8")) as {
    entries: { tag: string; when: number }[];
  };
  // readMigrationFiles walks the journal in order, so entry i is file i.
  return migrations.map((migration, i) => {
    const entry = journal.entries[i];
    if (entry?.when !== migration.folderMillis)
      throw new Error("The migration journal changed while reading it.");
    return { ...migration, tag: entry.tag, txGroup: txGroupOf(migration.sql, entry.tag) };
  });
}

/** Consecutive files of one tx-group share a batch; every other file is a batch of its own. */
function toBatches(files: MigrationFile[]): Batch[] {
  const batches: Batch[] = [];
  for (const file of files) {
    const previous = batches.at(-1);
    if (file.txGroup && previous?.txGroup === file.txGroup) previous.files.push(file);
    else batches.push({ txGroup: file.txGroup, files: [file] });
  }
  return batches;
}

async function lastAppliedMillis(client: Client): Promise<number | null> {
  // Drizzle's own bookkeeping table, created the way its migrator creates it.
  await client.query("CREATE SCHEMA IF NOT EXISTS drizzle");
  await client.query(
    "CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)"
  );
  const { rows } = await client.query<{ last: string | null }>(
    "SELECT max(created_at)::text AS last FROM drizzle.__drizzle_migrations"
  );
  return rows[0].last == null ? null : Number(rows[0].last);
}

async function applyBatch(client: Client, batch: Batch) {
  const names = batch.files.map((file) => file.tag).join(", ");
  console.log(batch.txGroup ? `  tx-group ${batch.txGroup}: ${names}` : `  ${names}`);

  let current = { tag: "", statement: 0, of: 0 };
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL lock_timeout = '10s'");
    for (const file of batch.files) {
      for (const [i, statement] of file.sql.entries()) {
        current = { tag: file.tag, statement: i + 1, of: file.sql.length };
        await client.query(statement);
      }
      await client.query(
        "INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)",
        [file.hash, file.folderMillis]
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    const where = current.tag
      ? ` in ${current.tag}, statement ${current.statement} of ${current.of}`
      : "";
    const rolledBack =
      batch.files.length > 1 ? `the whole tx-group (${names})` : batch.files[0].tag;
    throw new Error(`Failed${where}. Rolled back ${rolledBack}.`, { cause: error });
  }
}

function describeError(error: unknown): string {
  if (error instanceof Refusal) return `Refused: ${error.message}`;
  if (!(error instanceof Error)) return String(error);
  const lines = [error.message];
  const cause = error.cause as (Error & Record<string, unknown>) | undefined;
  if (cause instanceof Error) {
    lines.push(`  ${cause.message}`);
    // Postgres error fields, as node-postgres exposes them.
    for (const field of ["code", "detail", "hint", "where"]) {
      if (cause[field]) lines.push(`  ${field}: ${String(cause[field])}`);
    }
  }
  return lines.join("\n");
}

async function main() {
  const { target, continueGroup, through, includeDrop } = readCli(process.argv.slice(2));
  const files = readMigrations();

  console.log(`Migrating ${target.label} on ${target.host}`);
  const client = new Client(clientConfig(target.url));
  await client.connect();
  try {
    const last = await lastAppliedMillis(client);
    const lastFile = files.find((file) => file.folderMillis === last);
    if (last != null)
      console.log(`Last applied: ${lastFile?.tag ?? `${last} (no file in this folder)`}`);

    const unapplied = files.filter((file) => last == null || file.folderMillis > last);
    const pending =
      through === undefined ? unapplied : pendingThrough(files, unapplied, through, includeDrop);
    if (pending.length === 0) {
      console.log("nothing to apply");
      return;
    }
    // A group lands whole. If its first files are already in, the rest would run on their own.
    const group = pending[0].txGroup;
    if (group && lastFile?.txGroup === group && !continueGroup) {
      throw new Refusal(
        `tx-group ${group} is partly applied (last: ${lastFile.tag}). Finish it deliberately: ` +
          "reset the branch and apply the whole group, or pass --continue-group to apply the rest on its own."
      );
    }
    console.log(`Applying ${pending.length} file${pending.length === 1 ? "" : "s"}:`);
    for (const batch of toBatches(pending)) await applyBatch(client, batch);
    console.log(`Done: ${target.host} is at ${pending[pending.length - 1].tag}`);
    const held = unapplied.length - pending.length;
    if (held > 0) console.log(`Held back by --through: ${held} file${held === 1 ? "" : "s"}`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(describeError(error));
  process.exitCode = 1;
});
