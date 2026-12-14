import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * What keeps trip_figures right (docs/ARCHITECTURE.md 2): a trip's money is written only by
 * the six write files, whose callers hold lockTrip (it stamps the trip's figures stale); the
 * figures have one writer; and nothing that moves money reads them: only reads import the
 * table, and use cases, jobs and flows import none of those reads. Imports are what is checked.
 */
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

const MONEY_WRITERS = [
  "features/commissions/queries/commissions.writes.ts",
  "features/owner-payouts/queries/payouts.writes.ts",
  "features/payments/queries/payments.writes.ts",
  "features/trips/queries/trip-boats.writes.ts",
  "features/trips/queries/trip-lines.writes.ts",
  "features/trips/queries/trips.writes.ts",
];
const FIGURES_WRITER = "features/money/queries/trip-figures.writes.ts";

/** Each money table as Drizzle and as SQL name it. */
const MONEY_TABLES = {
  trips: "trip",
  tripBoats: "trip_boat",
  tripLines: "trip_line",
  tripCosts: "trip_cost",
  payments: "payment",
  refunds: "refund",
  disputes: "dispute",
  commissions: "commission",
  ownerPayouts: "owner_payout",
};

/** A write to one of these tables: through Drizzle, or as SQL (the name bare, quoted or `${table}`). */
function writesTo(tables: Record<string, string>): RegExp {
  const drizzle = Object.keys(tables).join("|");
  const sql = Object.entries(tables)
    .flatMap(([table, name]) => [name, `"${name}"`, `\\$\\{${table}\\}`])
    .join("|");
  return new RegExp(
    `\\.(insert|update|delete)\\(\\s*(${drizzle})\\s*\\)` +
      `|\\b(insert\\s+into|delete\\s+from)\\s+(${sql})(?![\\w"])` +
      `|\\bupdate\\s+(${sql})\\s+set\\b`,
    "i"
  );
}

const SOURCES = ["app", "features", "shared"].flatMap((dir) =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => join(dir, f))
);

function filesMatching(pattern: RegExp): string[] {
  return SOURCES.filter((file) => pattern.test(readFileSync(join(ROOT, file), "utf8"))).sort();
}

const TABLE_IMPORT = /import\s[^;]*\btripFigures\b[^;]*from\s+"@\/database\/schema/;

/** What sends, pays, refunds, releases or reminds: use cases, jobs and flows. */
const ACTING = /\/(use-cases|jobs)\/|\.flow\.ts$/;
/** The refresh's own driver reads which trips are behind; it acts on nothing else. */
const REFRESH_FLOW = "features/money/use-cases/refresh-trip-figures.flow.ts";

/**
 * What acting code may take from a file that reads trip_figures: reads that never touch the
 * table, and tripsNeedingWork, whose stored balance only adds trips (a trip whose row is behind
 * is a candidate too) for the job to decide on facts (R1's corollary).
 */
const NOT_FIGURES = new Set([
  "findTripIdByInquiry",
  "getBrokerNames",
  "getCommissionOwners",
  "getCommissionTrip",
  "getTrip",
  "getTripTimezone",
  "getUserName",
  "tripsNeedingWork",
]);

/** The file's named value imports, each with the file it names. */
function importsOf(file: string): { source: string; name: string }[] {
  const text = readFileSync(join(ROOT, file), "utf8");
  return [...text.matchAll(/import\s+\{([^}]*)\}\s+from\s+"([^"]+)"/g)].flatMap(
    ([, names, from]) => {
      const source = `${from.startsWith("@/") ? from.slice(2) : join(dirname(file), from)}.ts`;
      return names
        .split(",")
        .map((n) => n.trim())
        .filter((n) => n !== "" && !n.startsWith("type "))
        .map((name) => ({ source, name }));
    }
  );
}

describe("money writes", () => {
  it("a trip's money tables are written only by the six write files", () => {
    expect(filesMatching(writesTo(MONEY_TABLES))).toEqual(MONEY_WRITERS);
  });

  it("trip_figures has one writer", () => {
    expect(filesMatching(writesTo({ tripFigures: "trip_figures" }))).toEqual([FIGURES_WRITER]);
  });

  it("only reads import trip_figures", () => {
    const importers = filesMatching(TABLE_IMPORT).filter((file) => file !== FIGURES_WRITER);
    expect(
      importers.filter((file) => !/^features\/[^/]+\/queries\/[^/]+\.reads\.ts$/.test(file))
    ).toEqual([]);
    // The scan sees the import at all: the catch-up's read is one.
    expect(importers).toContain("features/money/queries/trip-figures.reads.ts");
  });

  it("nothing that moves money imports a read of trip_figures", () => {
    const readers = new Set(filesMatching(TABLE_IMPORT).filter((file) => file !== FIGURES_WRITER));
    const taken = SOURCES.filter((file) => ACTING.test(file) && file !== REFRESH_FLOW).flatMap(
      (file) =>
        importsOf(file)
          .filter((i) => readers.has(i.source))
          .map((i) => ({ file, name: i.name }))
    );
    expect(taken.filter((t) => !NOT_FIGURES.has(t.name))).toEqual([]);
    // The scan sees such an import at all.
    expect(taken).toContainEqual({
      file: "features/jobs/jobs/balance-reminders.ts",
      name: "tripsNeedingWork",
    });
  });
});
