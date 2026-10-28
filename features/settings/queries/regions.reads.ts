import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats, regions } from "@/database/schema";
import type { RegionChoice, RegionRow } from "@/features/settings/settings.types";
import type { RegionId } from "@/shared/domain/values";

/** Every region, in their order, with how many boats (and live boats) each holds. */
export async function listRegions(q: Queryable): Promise<RegionRow[]> {
  const rows = await q
    .select({
      id: regions.id,
      name: regions.name,
      timezone: regions.timezone,
      isActive: regions.isActive,
      boatCount: count(boats.id),
      liveBoatCount: sql<number>`count(*) filter (where ${boats.active})`.mapWith(Number),
    })
    .from(regions)
    .leftJoin(boats, eq(boats.regionId, regions.id))
    .groupBy(regions.id, regions.name, regions.timezone, regions.isActive, regions.sortOrder)
    .orderBy(asc(regions.sortOrder), asc(regions.id));
  // region_id_valid (a CHECK on REGION_IDS) makes the column a RegionId.
  return rows.map((r) => ({ ...r, id: r.id as RegionId }));
}

/** Every region, in their order, on or off: what the region pickers choose from. */
export async function listRegionChoices(q: Queryable): Promise<RegionChoice[]> {
  const rows = await q
    .select({ id: regions.id, name: regions.name, timezone: regions.timezone, isActive: regions.isActive })
    .from(regions)
    .orderBy(asc(regions.sortOrder), asc(regions.id));
  // region_id_valid (a CHECK on REGION_IDS) makes the column a RegionId.
  return rows.map((r) => ({ ...r, id: r.id as RegionId }));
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
  return new Map(rows.map((r) => [r.id as RegionId, { name: r.name, isActive: r.isActive }]));
}
