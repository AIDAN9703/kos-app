import { getTableColumns, inArray, sql } from "drizzle-orm";
import type { Queryable, Tx } from "@/database/client";
import { tripFigures } from "@/database/schema";
import { tripRefs } from "@/features/money/queries/trip-figures.reads";
import { loadTripMoneyInputs } from "@/features/trips/queries/trip-money.reads";
import { uniqueIds } from "@/features/trips/queries/trip-sql";
import { clearFiguresStale, lockTripsForRefresh } from "@/features/trips/queries/trips.writes";
import { differingFigures, figuresFor, FIGURES_VERSION, type TripFigures } from "@/shared/money";

type Stored = Omit<typeof tripFigures.$inferSelect, "tripId" | "rulesVersion" | "computedAt">;
// A field added to moneyStanding or tripEconomics fails here until trip_figures has its column, and the reverse.
const _columnsAreTheFigures: [Stored] extends [TripFigures]
  ? [TripFigures] extends [Stored]
    ? true
    : never
  : never = true;

export interface RefreshResult {
  /** Trips locked and now current. */
  refreshed: string[];
  /**
   * Rows written because they were missing or differed, with the columns that did. wasCurrent:
   * the trip was unmarked, so a missing row or one at this rules version that differed is drift.
   */
  changed: { tripId: string; columns: string[]; wasCurrent: boolean }[];
  /** Trips whose figures could not be worked out (logged; left stale). */
  failed: string[];
  /** Asked for but locked elsewhere, gone, or stored by a newer build. */
  skipped: number;
}

// Every column but the key takes the new row's value. computed_at's is its default, now().
const { tripId: _key, ...written } = getTableColumns(tripFigures);
const NEW_VALUES = Object.fromEntries(
  Object.entries(written).map(([field, column]) => [field, sql.raw(`excluded.${column.name}`)])
);

/**
 * Brings these trips' trip_figures rows up to date: locks the trips (skipping any in use: whoever
 * holds one refreshes it after their own commit), loads their facts, works each row out with
 * figuresFor, writes the rows that are missing or differ, and clears figures_stale_at. The only
 * writer of trip_figures. Safe to repeat: a second run writes nothing.
 */
export async function refreshTripFigures(tx: Tx, tripIds: string[]): Promise<RefreshResult> {
  const ids = uniqueIds(tripIds);
  const result: RefreshResult = { refreshed: [], changed: [], failed: [], skipped: 0 };
  const locked = await lockTripsForRefresh(tx, ids);
  if (locked.length > 0) {
    const lockedIds = locked.map((t) => t.id);
    const inputs = await loadTripMoneyInputs(tx, lockedIds);
    const stored = new Map(
      (await tx.select().from(tripFigures).where(inArray(tripFigures.tripId, lockedIds))).map(
        (row) => [row.tripId, row]
      )
    );
    const rows: (typeof tripFigures.$inferInsert)[] = [];
    for (const { id, stale } of locked) {
      const was = stored.get(id) ?? null;
      // An old build during a rollout must not write old-rule figures over new ones: the row
      // and its stamp stay for the new build.
      if (was && was.rulesVersion > FIGURES_VERSION) continue;
      try {
        const { facts, timezone } = inputs.get(id)!;
        const fresh = figuresFor(facts, timezone);
        const columns = differingFigures(was, fresh).map((field) => tripFigures[field].name);
        if (was && columns.length === 0 && was.rulesVersion < FIGURES_VERSION) {
          columns.push(tripFigures.rulesVersion.name);
        }
        if (columns.length > 0) {
          rows.push({ tripId: id, rulesVersion: FIGURES_VERSION, ...fresh });
          result.changed.push({
            tripId: id,
            columns,
            wasCurrent: !stale && (was === null || was.rulesVersion === FIGURES_VERSION),
          });
        }
        result.refreshed.push(id);
      } catch (error) {
        console.error("[trip-figures]", id, error);
        result.failed.push(id);
      }
    }
    if (rows.length > 0) {
      await tx
        .insert(tripFigures)
        .values(rows)
        .onConflictDoUpdate({ target: tripFigures.tripId, set: NEW_VALUES });
    }
    if (result.refreshed.length > 0) await clearFiguresStale(tx, result.refreshed);
  }
  result.skipped = ids.length - result.refreshed.length - result.failed.length;
  return result;
}

/**
 * Refreshes every trip `pages` lists, one transaction per page, opened by `inTx` (the app's
 * runner, or a script's own). The cursor moves past each page, so a trip in use or one that
 * can't be worked out is tried once per run, not forever.
 */
export async function refreshPages(
  q: Queryable,
  pages: (q: Queryable, o: { afterId?: string; limit: number }) => Promise<string[]>,
  limit: number,
  inTx: (work: (tx: Tx) => Promise<RefreshResult>) => Promise<RefreshResult>
): Promise<RefreshResult> {
  const all: RefreshResult = { refreshed: [], changed: [], failed: [], skipped: 0 };
  for (let afterId: string | undefined; ; ) {
    const ids = await pages(q, { afterId, limit });
    if (ids.length === 0) return all;
    const page = await inTx((tx) => refreshTripFigures(tx, ids));
    all.refreshed.push(...page.refreshed);
    all.changed.push(...page.changed);
    all.failed.push(...page.failed);
    all.skipped += page.skipped;
    afterId = ids.at(-1);
  }
}

/** "KOS-1042 differed: kos_keeps_cents, kos_net_cents", one line per trip changed or failed. */
export async function refreshNotes(
  q: Queryable,
  changed: RefreshResult["changed"],
  failed: string[]
): Promise<string[]> {
  if (changed.length + failed.length === 0) return [];
  const refs = await tripRefs(q, [...changed.map((c) => c.tripId), ...failed]);
  const ref = (id: string) => refs.get(id) ?? id;
  return [
    ...changed.map(
      (c) => `${ref(c.tripId)} ${c.wasCurrent ? "differed" : "was behind"}: ${c.columns.join(", ")}`
    ),
    ...failed.map((id) => `${ref(id)} couldn't be worked out`),
  ];
}
