import { eq } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { regions } from "@/database/schema";
import type { RegionId } from "@/shared/domain/values";
import { InvalidFields, isUniqueViolation } from "@/shared/lib/errors";

export type RegionDbRow = typeof regions.$inferSelect;

/** Locks the region's row (SELECT … FOR UPDATE); null when there's no such region. */
export async function lockRegion(tx: Tx, regionId: RegionId): Promise<RegionDbRow | null> {
  const [row] = await tx.select().from(regions).where(eq(regions.id, regionId)).for("update");
  return row ?? null;
}

/** Another region has the name (region_name_idx): said under the name field. */
function nameTaken(error: unknown): unknown {
  if (!isUniqueViolation(error, "region_name_idx")) return error;
  const message = "There's already a region by that name.";
  return new InvalidFields({ name: [message] }, message);
}

/** A new region. InvalidFields when another one has its name. */
export async function insertRegion(tx: Tx, row: typeof regions.$inferInsert): Promise<void> {
  try {
    await tx.insert(regions).values(row);
  } catch (error) {
    throw nameTaken(error);
  }
}

/** Changes a region the caller has locked (never its id). */
export async function updateRegion(
  tx: Tx,
  regionId: RegionId,
  patch: Partial<Omit<typeof regions.$inferInsert, "id">>
): Promise<void> {
  try {
    await tx.update(regions).set(patch).where(eq(regions.id, regionId));
  } catch (error) {
    throw nameTaken(error);
  }
}
