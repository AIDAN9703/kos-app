#!/usr/bin/env tsx
/**
 * Keeps drizzle-kit's snapshots in step with the TS schema (SCHEMA §6).
 *
 *   npx tsx database/scripts/schema-sync.ts rebaseline <idx> [--allow-older]
 *                                                              meta/<idx>_snapshot.json := the TS schema
 *   npx tsx database/scripts/schema-sync.ts check              the newest snapshot matches the TS schema
 *   npx tsx database/scripts/schema-sync.ts drift [--url-env <NAME>]
 *                                                              what push would change on DATABASE_URL (or NAME)
 *
 * `drizzle-kit generate --custom` copies the previous snapshot as the new one, so a
 * custom file that changes the schema (a rename, a late constraint) leaves its snapshot
 * behind the TS. `rebaseline` writes the TS schema into it, keeping the file's `id` and
 * `prevId` so the snapshot chain stays whole. Run it after every custom file. It refuses
 * any snapshot but the newest: the TS holds every later migration's changes too.
 * `--allow-older` overrides that, for repairing history on purpose.
 *
 * `check` fails when the TS has changes no migration holds yet. It never prompts: a diff
 * that would need drizzle-kit's rename question is reported as a diff.
 *
 * `drift` is advisory. It compares the TS with what a database really has, prints the statements
 * push would run, and applies nothing, on a read-only session. A constraint push would only
 * re-create under the same name is listed apart when the database's copy says the same (see
 * recreatedConstraints), and so is boat.location's PostGIS type when the database has the TS's
 * (see GEOMETRY_TYPE). push compares CHECKs by name only, so drift compares their bodies itself
 * (see differingChecks). Anything else is a bug. It prints the host only, never the URL.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { config } from "dotenv";
import type { SQL } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { PgDialect } from "drizzle-orm/pg-core";
import { generateDrizzleJson, generateMigration, pushSchema } from "drizzle-kit/api";
import { Pool, type PoolConfig } from "pg";
import * as schema from "@/database/schema";

config({ path: ".env.local", quiet: true });

const META_FOLDER = "./database/migrations/meta";
/** Not in the TS schema: PostGIS's own tables (as drizzle.config.ts), and 0087's helper tables. */
const TABLES_FILTER = [
  "!spatial_ref_sys",
  "!topology",
  "!geography_columns",
  "!geometry_columns",
  "!rebuild_*",
];
/**
 * The table filter hides rebuild_log, but not the sequence behind its identity column,
 * which push would then drop.
 */
const HELPER_SEQUENCE = /^DROP SEQUENCE "public"\."rebuild_[^"]*";?$/;
/**
 * push emits this for boat.location on every run: drizzle-kit drops the SRID and the case
 * of the TS's geometry(Point,4326). Noise only when the database has exactly that type.
 */
const GEOMETRY_TYPE =
  /^ALTER TABLE "boat" ALTER COLUMN "location" SET DATA TYPE geometry\(point\);?$/;
const LOCATION_TYPE = "geometry(Point,4326)";
/** The Postgres schemas the TS holds (as drizzle.config.ts). Neon's own aren't compared. */
const SCHEMAS = ["public", "marketing"];
const NEON_DOMAIN = ".neon.tech";

type Journal = { entries: { idx: number; tag: string }[] };
/**
 * A snapshot, as far as it's read here. drizzle-kit's own type
 * (DrizzleSnapshotJSON) is written against zod 3 and resolves to `any` now the
 * app is on zod 4, so the fields are spelled out.
 */
type SnapshotTable = {
  name: string;
  schema: string;
  columns: Record<string, unknown>;
  checkConstraints: Record<string, { name: string; value: string }>;
};
type SnapshotKind = "schemas" | "enums" | "sequences" | "roles" | "policies" | "views";
type Snapshot = Record<SnapshotKind, Record<string, unknown>> & {
  id: string;
  prevId: string;
  tables: Record<string, SnapshotTable>;
};

class Refusal extends Error {}

function readJournal(): Journal["entries"] {
  const { entries } = JSON.parse(readFileSync(`${META_FOLDER}/_journal.json`, "utf8")) as Journal;
  if (entries.length === 0) throw new Refusal("The migration journal is empty.");
  return entries;
}

function snapshotPath(idx: number): string {
  return `${META_FOLDER}/${String(idx).padStart(4, "0")}_snapshot.json`;
}

function readSnapshot(idx: number): Snapshot {
  return JSON.parse(readFileSync(snapshotPath(idx), "utf8")) as Snapshot;
}

/** The TS schema as drizzle-kit serializes it (ids aside). */
function schemaSnapshot(): Omit<Snapshot, "id" | "prevId"> {
  const { id: _id, prevId: _prevId, ...rest } = generateDrizzleJson(schema);
  return rest;
}

// ---------------------------------------------------------------------------------------
// rebaseline

function rebaseline(arg: string | undefined, allowOlder: boolean) {
  const match = /^(\d{4})(?:_\S*)?$/.exec(arg ?? "");
  if (!match)
    throw new Refusal("Usage: schema-sync rebaseline <idx>, for example rebaseline 0084.");
  const entries = readJournal();
  const entry = entries.find((e) => e.idx === Number(match[1]));
  if (!entry) throw new Refusal(`Migration ${match[1]} isn't in the journal.`);
  const last = entries[entries.length - 1];
  if (entry.idx !== last.idx && !allowOlder) {
    throw new Refusal(
      `${entry.tag} isn't the newest migration (${last.tag}). The TS schema holds the later ` +
        "migrations' changes too, so they would land in its snapshot. Pass --allow-older if that's meant."
    );
  }

  const path = snapshotPath(entry.idx);
  const { id, prevId } = readSnapshot(entry.idx);
  // Key order as drizzle-kit writes it, so the diff of the file stays readable.
  writeFileSync(path, JSON.stringify({ id, prevId, ...schemaSnapshot() }, null, 2));
  console.log(`${entry.tag}: snapshot rebaselined from the TS schema.`);
  if (entry.idx !== last.idx)
    console.log("Note: it isn't the newest migration. Later snapshots keep what they had.");
}

// ---------------------------------------------------------------------------------------
// check

/**
 * Where drizzle-kit would ask "renamed or created?": something added and something
 * removed of the same kind (tables, or a table's columns, and so on). Its prompt can't
 * be answered here, so these are reported as the diff.
 */
function renameQuestions(prev: Snapshot, cur: Omit<Snapshot, "id" | "prevId">): string[] {
  const questions: string[] = [];
  const compare = (what: string, before: object = {}, after: object = {}) => {
    const [a, b] = [Object.keys(before), Object.keys(after)];
    const added = b.filter((key) => !a.includes(key));
    const removed = a.filter((key) => !b.includes(key));
    if (added.length > 0 && removed.length > 0) {
      questions.push(`${what}: added ${added.join(", ")}; removed ${removed.join(", ")}`);
    }
  };
  for (const kind of [
    "schemas",
    "enums",
    "sequences",
    "roles",
    "policies",
    "views",
    "tables",
  ] as const) {
    compare(kind, prev[kind], cur[kind]);
  }
  for (const [name, table] of Object.entries(cur.tables)) {
    const before = prev.tables[name];
    if (before) compare(`${name} columns`, before.columns, table.columns);
  }
  return questions;
}

async function check() {
  const entries = readJournal();
  const last = entries[entries.length - 1];
  const prev = readSnapshot(last.idx);
  const cur = schemaSnapshot();

  const questions = renameQuestions(prev, cur);
  const statements =
    questions.length > 0
      ? []
      : await generateMigration(prev, { ...cur, id: prev.id, prevId: prev.prevId });
  if (questions.length === 0 && statements.length === 0) {
    console.log(`No diff: the TS schema matches ${last.tag}'s snapshot.`);
    return;
  }
  console.log(
    `The TS schema differs from ${last.tag}'s snapshot. Generate a migration, or rebaseline after a custom one.`
  );
  for (const line of [...questions, ...statements]) console.log(`  ${line}`);
  process.exitCode = 1;
}

// ---------------------------------------------------------------------------------------
// drift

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

function parseUrl(value: string | undefined, envName: string): URL {
  if (!value) throw new Refusal(`${envName} is not set.`);
  try {
    return new URL(value);
  } catch {
    throw new Refusal(`${envName} is not a valid URL.`);
  }
}

/**
 * A read-only session on the direct host, with Neon's sslmode and channel_binding said in
 * pg's terms (as the migration runner does).
 */
function poolConfig(url: URL): PoolConfig {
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
    options: "-c default_transaction_read_only=on",
    max: 1,
  };
}

const ROW_COUNT = /^select count\(\*\) as count from /i;

/**
 * push counts a table's rows before a statement that could fail on data (a unique
 * constraint, a NOT NULL column), to ask whether to truncate the table first. Nothing is
 * applied here, so every such count answers 0: the question never comes up, and the list
 * stays the plain statements. Every other query reaches the database.
 */
function withoutRowCounts(db: NodePgDatabase): NodePgDatabase {
  const dialect = new PgDialect();
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (prop !== "execute") return Reflect.get(target, prop, receiver);
      return (query: SQL) =>
        ROW_COUNT.test(dialect.sqlToQuery(query).sql.trim())
          ? Promise.resolve({ rows: [{ count: 0 }] })
          : target.execute(query);
    },
  });
}

type NamedConstraint = {
  key: string;
  table: string;
  name: string;
  drop: boolean;
  definition: string;
};

/** What an `ALTER TABLE … DROP|ADD CONSTRAINT` names, as one key, and an ADD's definition. */
function namedConstraint(statement: string): NamedConstraint | null {
  const match = /^ALTER TABLE (\S+) (DROP|ADD) CONSTRAINT "([^"]+)"([\s\S]*?);?$/.exec(statement);
  if (!match) return null;
  const [, table, action, name, definition] = match;
  return {
    key: `${table}."${name}"`,
    table,
    name,
    drop: action === "DROP",
    definition: definition.trim(),
  };
}

/**
 * The constraints push would drop and add again under the same name, as their ADDs. push
 * reads a composite key's columns in table order, not key order, so every composite FK or
 * unique whose columns run in another order comes back here on every run
 * (boat_make_model_fk, busy_time_trip_boat_fk, …). Only sameAsDatabase can tell that noise
 * from a real change.
 */
function recreatedConstraints(statements: string[]): NamedConstraint[] {
  const named = statements.map(namedConstraint).filter((c): c is NamedConstraint => c !== null);
  const dropped = new Set(named.filter((c) => c.drop).map((c) => c.key));
  return named.filter((c) => !c.drop && dropped.has(c.key));
}

const FOREIGN_KEY = /^foreign key\(([^)]*)\)references ([^(]+)\(([^)]*)\)(.*)$/;
const REFERENTIAL_ACTION =
  /on (?:delete|update) (?:no action|restrict|cascade|set null|set default)/g;

/**
 * A constraint definition spelled one way, so drizzle's ADD and pg_get_constraintdef can be
 * compared: no quotes or `public.`, lower case, no spaces around brackets and commas, and
 * no NO ACTION (the default). An FK's (from, to) column pairs are sorted, since push loses
 * their order, and so are its ON DELETE and ON UPDATE, which drizzle and Postgres write in
 * opposite order.
 */
function canonicalConstraint(definition: string): string {
  const text = definition
    .replace(/"/g, "")
    .toLowerCase()
    .replace(/\bpublic\./g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([(),])\s*/g, "$1")
    .replace(/ ?on (?:delete|update) no action/g, "")
    .trim();
  const fk = FOREIGN_KEY.exec(text);
  if (!fk) return text;
  const [, from, target, to, rest] = fk;
  const toColumns = to.split(",");
  const pairs = from.split(",").map((column, i) => `${column}>${toColumns[i]}`);
  const actions = rest.match(REFERENTIAL_ACTION) ?? [];
  const other = rest.replace(REFERENTIAL_ACTION, "").replace(/\s+/g, " ").trim();
  return [`foreign key ${target.trim()} ${pairs.sort().join(",")}`, ...actions.sort(), other]
    .join(" ")
    .trim();
}

/** Whether the database's copy of a constraint says what push's ADD would. */
async function sameAsDatabase(pool: Pool, constraint: NamedConstraint): Promise<boolean> {
  const { rows } = await pool.query<{ definition: string }>(
    "SELECT pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c WHERE c.conrelid = to_regclass($1) AND c.conname = $2",
    [constraint.table, constraint.name]
  );
  return (
    rows.length === 1 &&
    canonicalConstraint(rows[0].definition) === canonicalConstraint(constraint.definition)
  );
}

/** boat.location's type as the database spells it ("geometry(Point,4326)"), or null. */
async function locationType(pool: Pool): Promise<string | null> {
  const { rows } = await pool.query<{ type: string }>(
    "SELECT format_type(a.atttypid, a.atttypmod) AS type FROM pg_attribute a WHERE a.attrelid = to_regclass('public.boat') AND a.attname = 'location' AND NOT a.attisdropped"
  );
  return rows[0]?.type ?? null;
}

type ExplainRow = { "QUERY PLAN": { Plan: { Output: string[] } }[] };

const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;

/**
 * The CHECKs whose bodies differ between the TS and the database, for those both have
 * (push reports the rest). Postgres spells both sides: EXPLAIN VERBOSE deparses the TS
 * expression and the stored one (pg_get_expr) through the same parser, so IN, BETWEEN,
 * casts and brackets come out alike, and a different body comes out different. EXPLAIN
 * without ANALYZE runs nothing, so the read-only session allows it.
 */
async function differingChecks(pool: Pool): Promise<string[]> {
  const { rows } = await pool.query<{ key: string; expression: string }>(
    `SELECT n.nspname || '.' || r.relname || '.' || c.conname AS key, pg_get_expr(c.conbin, c.conrelid) AS expression
       FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid JOIN pg_namespace n ON n.oid = r.relnamespace
      WHERE c.contype = 'c'`
  );
  const stored = new Map(rows.map((row) => [row.key, row.expression]));

  const differing: string[] = [];
  for (const table of Object.values(schemaSnapshot().tables)) {
    const schemaName = table.schema || "public";
    for (const check of Object.values(table.checkConstraints)) {
      const key = `${schemaName}.${table.name}.${check.name}`;
      const expression = stored.get(key);
      if (expression === undefined) continue;
      try {
        const { rows: plan } = await pool.query<ExplainRow>(
          `EXPLAIN (VERBOSE, COSTS OFF, FORMAT JSON) SELECT (${check.value}), (${expression}) ` +
            `FROM ${quoteIdent(schemaName)}.${quoteIdent(table.name)}`
        );
        const [ts, db] = plan[0]["QUERY PLAN"][0].Plan.Output;
        if (ts !== db) differing.push(`${key}\n    TS: ${ts}\n    DB: ${db}`);
      } catch (error) {
        differing.push(
          `${key}: can't be compared (${error instanceof Error ? error.message : String(error)})`
        );
      }
    }
  }
  return differing;
}

async function drift(urlEnv: string | undefined) {
  const envName = urlEnv ?? "DATABASE_URL";
  const url = parseUrl(process.env[envName], envName);
  const prod = process.env.PROD_DATABASE_URL;
  if (prod && sameEndpoint(url.hostname, parseUrl(prod, "PROD_DATABASE_URL").hostname)) {
    throw new Refusal(
      `${envName} is the prod database. drift runs on dev and rehearsal branches only.`
    );
  }
  const host = directHost(url.hostname);
  console.log(`Drift on ${host} (${envName}): advisory, nothing is applied.`);

  // push asks "renamed or created?" when the database is behind. Nothing is applied here,
  // so an answer means nothing: without a TTY it reports that instead of asking.
  Object.defineProperty(process.stdin, "isTTY", { value: false, configurable: true });

  const pool = new Pool(poolConfig(url));
  try {
    const { statementsToExecute } = await pushSchema(
      schema,
      withoutRowCounts(drizzle(pool)),
      SCHEMAS,
      TABLES_FILTER,
      ["postgis"]
    );
    const statements = statementsToExecute
      .map((statement) => statement.trim())
      .filter((statement) => !HELPER_SEQUENCE.test(statement));
    const noise = new Set<string>();
    for (const constraint of recreatedConstraints(statements)) {
      if (await sameAsDatabase(pool, constraint)) noise.add(constraint.key);
    }
    const dbLocationType = statements.some((statement) => GEOMETRY_TYPE.test(statement))
      ? await locationType(pool)
      : null;
    const geometryNoise = dbLocationType === LOCATION_TYPE;
    const real = statements.filter(
      (statement) =>
        !(geometryNoise && GEOMETRY_TYPE.test(statement)) &&
        !noise.has(namedConstraint(statement)?.key ?? "")
    );
    const checks = await differingChecks(pool);

    if (noise.size > 0) {
      console.log(
        `Re-created under the same name, but the database already has that definition (${noise.size}): noise.`
      );
      for (const key of noise) console.log(`  ${key}`);
    }
    if (geometryNoise) {
      console.log(
        `boat.location as geometry(point): noise, the database has ${LOCATION_TYPE} and drizzle-kit drops the SRID and the case.`
      );
    }
    if (real.length > 0) {
      console.log(`Drift: ${real.length} statement${real.length === 1 ? "" : "s"} push would run.`);
      for (const statement of real) {
        const has = GEOMETRY_TYPE.test(statement)
          ? ` (the database has ${dbLocationType ?? "no such column"})`
          : "";
        console.log(`  ${statement}${has}`);
      }
    }
    if (checks.length > 0) {
      console.log(`CHECK text differs (verify): ${checks.length}.`);
      for (const check of checks) console.log(`  ${check}`);
    }
    if (real.length === 0 && checks.length === 0) console.log("No drift.");
  } catch (error) {
    if (error instanceof Error && /Interactive prompts require a TTY/.test(error.message)) {
      console.log(
        "Drift can't be listed: tables or columns were added and removed together, which push reads as"
      );
      console.log("a possible rename. Is the database at the newest migration?");
      return;
    }
    throw error;
  } finally {
    await pool.end();
  }
}

// ---------------------------------------------------------------------------------------

async function main() {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: { "url-env": { type: "string" }, "allow-older": { type: "boolean", default: false } },
    allowPositionals: true,
  });
  const [command, arg, ...extra] = positionals;
  if (extra.length > 0) throw new Refusal(`Unexpected arguments: ${extra.join(" ")}`);
  if (values["url-env"] !== undefined && command !== "drift")
    throw new Refusal("--url-env is for drift only.");
  if (values["allow-older"] && command !== "rebaseline")
    throw new Refusal("--allow-older is for rebaseline only.");

  if (command === "rebaseline") return rebaseline(arg, values["allow-older"]);
  if (arg !== undefined) throw new Refusal(`Unexpected argument: ${arg}`);
  if (command === "check") return check();
  if (command === "drift") return drift(values["url-env"]);
  throw new Refusal(
    "Usage: schema-sync rebaseline <idx> [--allow-older] | check | drift [--url-env <NAME>]"
  );
}

main().catch((error) => {
  console.error(error instanceof Refusal ? `Refused: ${error.message}` : error);
  process.exitCode = 1;
});
