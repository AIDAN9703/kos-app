import { drizzle } from "drizzle-orm/pg-proxy";
import type { Queryable } from "@/database/client";

/**
 * Runs a few of the app's Postgres reads on SQLite, in memory, so a unit test
 * can check what a query answers rather than how it is spelled. Node carries
 * SQLite, so there is nothing to install and no database to reach. It knows
 * only the Postgres the marketing, Directory and guest search reads use (see
 * `toSqlite`); the same rules are checked on real Postgres in test/db.
 */

interface Statement {
  all(params: Record<string, unknown>): unknown[];
  run(...params: unknown[]): unknown;
  setReturnArrays?(on: boolean): void;
}
interface Sqlite {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  function(name: string, o: { varargs: boolean }, fn: (...args: unknown[]) => unknown): void;
}

export interface MemoryDb {
  /** For the app's reads. */
  q: Queryable;
  insert(table: string, row: Record<string, unknown>): void;
}

/** The Postgres these reads use, in SQLite's words. */
export function toSqlite(sql: string): string {
  return sql
    .replace(
      /string_to_array\((coalesce\([^()]*\)), ','\) && ARRAY\[([^\]]*)\]/g,
      "has_any_role($1, $2)"
    )
    .replace(/('[a-z]+') = ANY\(string_to_array\(([^(),]+), ','\)\)/g, "has_any_role($2, $1)")
    .replace(/::[a-z]+/g, "")
    .replace(/ ~ /g, " REGEXP ")
    .replace(/ ilike /gi, " like ");
}

const stored = (v: unknown) =>
  v instanceof Date ? v.toISOString() : typeof v === "boolean" ? Number(v) : (v ?? null);

/**
 * A database with these tables (their CREATE statements), or null on a Node
 * too old to carry SQLite, where the test skips itself.
 */
export function memoryDb(tables: string): MemoryDb | null {
  const sqlite = (
    process as { getBuiltinModule?: (id: string) => object | undefined }
  ).getBuiltinModule?.("node:sqlite") as { DatabaseSync: new (path: string) => Sqlite } | undefined;
  if (!sqlite) return null;
  const db = new sqlite.DatabaseSync(":memory:");
  if (!db.prepare("select 1").setReturnArrays) return null;
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  // `value REGEXP pattern` calls regexp(pattern, value). A NULL is never a match, nor a miss.
  db.function("regexp", { varargs: true }, (pattern, value) =>
    text(value) === null ? null : Number(new RegExp(String(pattern)).test(String(value)))
  );
  db.function("has_any_role", { varargs: true }, (held, ...asked) =>
    Number(
      String(held)
        .split(",")
        .some((role) => asked.includes(role))
    )
  );
  db.function("btrim", { varargs: true }, (v) => text(v)?.replace(/^ +| +$/g, "") ?? null);
  // Postgres writes a group as \1, JavaScript as $1.
  db.function("regexp_replace", { varargs: true }, (value, pattern, replacement, flags) =>
    text(value) === null
      ? null
      : String(value).replace(
          new RegExp(String(pattern), text(flags) ?? ""),
          String(replacement).replace(/\\(\d)/g, "$$$1")
        )
  );
  // Postgres's greatest() passes over a NULL; SQLite's max() doesn't.
  db.function("greatest", { varargs: true }, (...values) =>
    values.reduce((a, b) => (a === null || (b !== null && String(b) > String(a)) ? b : a), null)
  );
  db.exec(tables);

  const q = drizzle(async (sql, params, method) => {
    const statement = db.prepare(toSqlite(sql));
    // A raw query (q.execute) answers { rows }, with the columns by name.
    const raw = method === "execute";
    statement.setReturnArrays?.(!raw);
    const named = Object.fromEntries(params.map((p, i) => [`$${i + 1}`, stored(p)]));
    const rows = statement.all(named);
    return { rows: raw ? ({ rows } as unknown as unknown[]) : rows };
  });
  return {
    q: q as unknown as Queryable,
    insert(table, row) {
      const names = Object.keys(row);
      db.prepare(
        `INSERT INTO "${table}" (${names.map((n) => `"${n}"`).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`
      ).run(...names.map((n) => stored(row[n])));
    },
  };
}
