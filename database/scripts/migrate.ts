#!/usr/bin/env tsx
/**
 * Applies pending migrations, one transaction per file (ARCHITECTURE 12.1).
 *
 *   npm run db:migrate:dev                                   DATABASE_URL; never the prod host
 *   npm run db:migrate:prod -- --confirm-prod=<prod host>    PROD_DATABASE_URL, from main
 *   tsx database/scripts/migrate.ts deploy                   in Vercel's build (build:deploy):
 *                                                            the production build of main
 *                                                            migrates the live database
 *                                                            before the new code is live;
 *                                                            any other build changes nothing
 *   npx tsx database/scripts/migrate.ts --url-env <NAME>     another env var (rehearsals)
 *
 * `--through <tag>` (any target) stops after that file, e.g. `--through 0087_rebuild-data`
 * to run the rebuild group and hold back everything after it: at the cutover the report,
 * after-rebuild and the branch kept at 0087 come before 0088 drops what they read (SCHEMA
 * §13). It refuses a stop inside a tx-group. It also refuses a run that would apply the
 * drop-legacy group (0088) on the way to a later tag, unless `--include-drop` says that's
 * meant. A run without `--through` applies everything pending; on prod that too is refused
 * while the drop is among it, until `--include-drop` is passed (with or without
 * `--through`), so a forgotten flag can't drop the legacy tables early. On any other
 * database a run without `--through` goes to the end, the drop included (a rehearsal).
 *
 * dev uses DATABASE_URL_UNPOOLED when it is set, and refuses if it names another database
 * than DATABASE_URL. Hosts are compared by Neon endpoint, so no spelling of the prod host
 * gets past the guards. With PROD_DATABASE_URL unset the prod host can't be ruled out, so
 * every target is refused.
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
import { assertDropMeant, pendingThrough } from "./migrate.rules";
import {
  Refusal,
  assertProdConfirmed,
  deployTarget,
  directUrl as envUrl,
  sameEndpoint,
} from "./target.rules";

config({ path: ".env.local", quiet: true });

const MIGRATIONS_FOLDER = "./database/migrations";
const TX_GROUP_HEADER = /^-- kos:tx-group (\S+)$/;

type MigrationFile = MigrationMeta & { tag: string; txGroup: string | null };
type Batch = { txGroup: string | null; files: MigrationFile[] };
type Target = { label: string; url: URL; host: string; isProd: boolean };
type Cli = {
  /** `skip`: this build has no database to change (deploy, outside production). */
  target: Target | { skip: string };
  continueGroup: boolean;
  through: string | undefined;
  includeDrop: boolean;
};

/** The variable's URL on its direct host, as Neon advises for migrations. */
function directUrl(name: string): URL {
  return envUrl(process.env, name);
}

function gitBranch(): string {
  return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" }).trim();
}

/** The prod host needs its host typed back and the release branch checked out. */
function confirmProd(host: string, typed: string | undefined) {
  assertProdConfirmed({ host, confirmProd: typed, branch: gitBranch, toDo: "migrate prod" });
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
  return {
    target: resolveTarget(positionals, values["url-env"], values["confirm-prod"]),
    continueGroup: values["continue-group"],
    through: values.through,
    includeDrop: values["include-drop"],
  };
}

/**
 * Where the run goes. With PROD_DATABASE_URL unset the prod host can't be ruled out, so
 * nothing is migrated. The prod host under any name needs --confirm-prod and main checked out.
 */
function resolveTarget(
  positionals: string[],
  urlEnv: string | undefined,
  typed: string | undefined
): Target | { skip: string } {
  // Vercel's build has no PROD_DATABASE_URL to compare with: which database this is comes
  // from the build's own environment (deployTarget).
  if (positionals[0] === "deploy") {
    if (positionals.length > 1 || urlEnv !== undefined || typed !== undefined) {
      throw new Refusal("deploy takes no target, --url-env or --confirm-prod.");
    }
    const deploy = deployTarget(process.env);
    if ("skip" in deploy) return deploy;
    return { label: "prod (deploy)", url: deploy.url, host: deploy.url.hostname, isProd: true };
  }
  if (!process.env.PROD_DATABASE_URL) {
    throw new Refusal("PROD_DATABASE_URL is not set, so the prod host can't be ruled out.");
  }
  const prod = directUrl("PROD_DATABASE_URL");
  const isProd = (host: string) => sameEndpoint(host, prod.hostname);

  if (urlEnv !== undefined) {
    if (positionals.length > 0)
      throw new Refusal("Pass a target (dev, prod) or --url-env, not both.");
    const url = directUrl(urlEnv);
    const onProd = isProd(url.hostname);
    if (onProd) confirmProd(url.hostname, typed);
    else if (typed !== undefined) throw new Refusal("--confirm-prod goes with the prod host.");
    return { label: urlEnv, url, host: url.hostname, isProd: onProd };
  }

  const [target = "dev", ...extra] = positionals;
  if (extra.length > 0) throw new Refusal(`Unexpected arguments: ${extra.join(" ")}`);

  if (target === "dev") {
    if (typed !== undefined) throw new Refusal("--confirm-prod goes with the prod host.");
    const databaseUrl = directUrl("DATABASE_URL");
    const unpooled = process.env.DATABASE_URL_UNPOOLED ? directUrl("DATABASE_URL_UNPOOLED") : null;
    if (isProd(databaseUrl.hostname)) {
      throw new Refusal("DATABASE_URL points at the prod host. dev never migrates prod.");
    }
    // The app and the tests use DATABASE_URL, so a stale UNPOOLED would migrate another branch.
    if (unpooled && !sameEndpoint(unpooled.hostname, databaseUrl.hostname)) {
      throw new Refusal("DATABASE_URL_UNPOOLED and DATABASE_URL point at different databases.");
    }
    const url = unpooled ?? databaseUrl;
    return { label: "dev", url, host: url.hostname, isProd: false };
  }

  if (target === "prod") {
    confirmProd(prod.hostname, typed);
    return { label: "prod", url: prod, host: prod.hostname, isProd: true };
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
  if ("skip" in target) {
    console.log(target.skip);
    return;
  }
  const files = readMigrations();

  console.log(`Migrating ${target.label} on ${target.host}`);
  const client = new Client(clientConfig(target.url));
  await client.connect();
  try {
    // One run at a time on a database: two builds of one release would both find the same
    // file pending. The lock is the session's, so it goes when the connection does.
    await client.query("SET lock_timeout = '120s'");
    await client.query("SELECT pg_advisory_lock(hashtext('kos:migrate'))");
    await client.query("RESET lock_timeout");
    const last = await lastAppliedMillis(client);
    const lastFile = files.find((file) => file.folderMillis === last);
    if (last != null)
      console.log(`Last applied: ${lastFile?.tag ?? `${last} (no file in this folder)`}`);

    const unapplied = files.filter((file) => last == null || file.folderMillis > last);
    const pending = through === undefined ? unapplied : pendingThrough(files, unapplied, through);
    assertDropMeant(pending, { isProd: target.isProd, through, includeDrop });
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
