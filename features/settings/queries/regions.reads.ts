import { and, asc, count, eq, inArray, isNull, max, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats, regions, trips } from "@/database/schema";
import type { RegionChoice, RegionRow } from "@/features/settings/settings.types";
import type { RegionId } from "@/shared/domain/values";

const inOrder = [asc(regions.sortOrder), asc(regions.name)] as const;

/** Every region, in their order, with how many boats, live boats and trips each holds. */
export async function listRegions(q: Queryable): Promise<RegionRow[]> {
  return q
    .select({
      id: regions.id,
      name: regions.name,
      timezone: regions.timezone,
      isActive: regions.isActive,
      seasonFrom: regions.seasonFrom,
      seasonTo: regions.seasonTo,
      boatCount: count(boats.id),
      liveBoatCount: sql<number>`count(*) filter (where ${boats.active})`.mapWith(Number),
      tripCount: sql<number>`(select count(*) from ${trips} t where t.region_id = ${regions.id})`.mapWith(Number),
    })
    .from(regions)
    .leftJoin(boats, eq(boats.regionId, regions.id))
    // The primary key: every other column of the region follows from it.
    .groupBy(regions.id)
    .orderBy(...inOrder);
}

/** Boats in no region (they can't be live): the ones staff still have to place. */
export async function countBoatsWithoutRegion(q: Queryable): Promise<number> {
  const [row] = await q.select({ n: count() }).from(boats).where(isNull(boats.regionId));
  return row?.n ?? 0;
}

/** Every region, in their order, on or off: what the region pickers choose from. */
export async function listRegionChoices(q: Queryable): Promise<RegionChoice[]> {
  return q
    .select({
      id: regions.id,
      name: regions.name,
      timezone: regions.timezone,
      isActive: regions.isActive,
      seasonFrom: regions.seasonFrom,
      seasonTo: regions.seasonTo,
    })
    .from(regions)
    .orderBy(...inOrder);
}

/** The region's time zone; null when there's no such region. */
export async function getRegionTimezone(q: Queryable, regionId: RegionId): Promise<string | null> {
  const [row] = await q
    .select({ timezone: regions.timezone })
    .from(regions)
    .where(eq(regions.id, regionId));
  return row?.timezone ?? null;
}

/** Every region's id, and the order number the next one takes. */
export async function getRegionIdsAndNextOrder(
  q: Queryable
): Promise<{ ids: RegionId[]; nextOrder: number }> {
  const rows = await q.select({ id: regions.id }).from(regions);
  const [last] = await q.select({ n: max(regions.sortOrder) }).from(regions);
  return { ids: rows.map((r) => r.id), nextOrder: (last?.n ?? 0) + 1 };
}

/** How many boats and trips sit in the region, any state: with either, its time zone is fixed. */
export async function countRegionUse(
  q: Queryable,
  regionId: RegionId
): Promise<{ boatCount: number; tripCount: number }> {
  const [b] = await q.select({ n: count() }).from(boats).where(eq(boats.regionId, regionId));
  const [t] = await q.select({ n: count() }).from(trips).where(eq(trips.regionId, regionId));
  return { boatCount: b?.n ?? 0, tripCount: t?.n ?? 0 };
}

/** How many live boats sit in the region. */
export async function countLiveBoats(q: Queryable, regionId: RegionId): Promise<number> {
  const [row] = await q
    .select({ n: count() })
    .from(boats)
    .where(and(eq(boats.regionId, regionId), eq(boats.active, true)));
  return row?.n ?? 0;
}

/** The regions' names and whether each is on, by id (missing ids are left out). */
export async function getRegionStates(
  q: Queryable,
  ids: readonly RegionId[]
): Promise<Map<RegionId, { name: string; isActive: boolean }>> {
  if (ids.length === 0) return new Map();
  const rows = await q
    .select({ id: regions.id, name: regions.name, isActive: regions.isActive })
    .from(regions)
    .where(inArray(regions.id, [...new Set(ids)]));
  return new Map(rows.map((r) => [r.id, { name: r.name, isActive: r.isActive }]));
}
