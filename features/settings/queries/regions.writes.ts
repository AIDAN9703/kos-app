import { eq } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { regions } from "@/database/schema";
import type { RegionId } from "@/shared/domain/values";

/** Locks the region's row (SELECT … FOR UPDATE); null when there's no such region. */
export async function lockRegion(
  tx: Tx,
  regionId: RegionId
): Promise<{ id: RegionId; name: string; isActive: boolean } | null> {
  const [row] = await tx
    .select({ id: regions.id, name: regions.name, isActive: regions.isActive })
    .from(regions)
    .where(eq(regions.id, regionId))
    .for("update");
  return row ? { ...row, id: row.id as RegionId } : null;
}

/** Turns the region on or off (region.is_active). */
export async function setRegionActiveRow(tx: Tx, regionId: RegionId, active: boolean): Promise<void> {
  await tx.update(regions).set({ isActive: active }).where(eq(regions.id, regionId));
}
