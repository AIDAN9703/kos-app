import { eq, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { boats } from "@/database/schema";
import type { boatCategoryEnum } from "@/database/schema/enums";
import { AccessDenied } from "@/shared/lib/errors";

/**
 * The listing columns an owner edits on their boat's Listing tab (PORTALS
 * 4.2, rule 3.4): photos, description, specs, features and the insurance
 * policy. Not the name, the make and model, where it leaves from, pricing or
 * staff fields.
 */
export interface OwnerListingPatch {
  description?: string | null;
  category?: (typeof boatCategoryEnum.enumValues)[number];
  lengthFt?: number;
  sleeps?: number | null;
  bathrooms?: number | null;
  features?: string[];
  safetyEquipment?: string[];
  mainImage?: string | null;
  galleryImages?: string[];
  insuranceInfo?: string | null;
  insuranceDocumentUrl?: string | null;
}

const LISTING_COLUMNS = {
  description: boats.description,
  category: boats.category,
  lengthFt: boats.lengthFt,
  sleeps: boats.sleeps,
  bathrooms: boats.bathrooms,
  features: boats.features,
  safetyEquipment: boats.safetyEquipment,
  mainImage: boats.mainImage,
  galleryImages: boats.galleryImages,
  insuranceInfo: boats.insuranceInfo,
  insuranceDocumentUrl: boats.insuranceDocumentUrl,
};

export const OWNER_LISTING_KEYS = Object.keys(LISTING_COLUMNS) as (keyof OwnerListingPatch)[];

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Writes the listing columns the patch sets (undefined = leave it). Returns
 * only what changed, before and after, for the event row.
 */
export async function updateBoatListingColumns(
  tx: Tx,
  boatId: string,
  patch: OwnerListingPatch
): Promise<{ before: Record<string, unknown>; after: Record<string, unknown> }> {
  const keys = OWNER_LISTING_KEYS.filter((k) => patch[k] !== undefined);
  if (keys.length === 0) return { before: {}, after: {} };
  const [row] = await tx
    .select(LISTING_COLUMNS)
    .from(boats)
    .where(eq(boats.id, boatId))
    .for("no key update");
  if (!row) throw new AccessDenied("That boat doesn't exist.", 404);

  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const k of keys) {
    if (same(row[k], patch[k])) continue;
    before[k] = row[k];
    after[k] = patch[k];
  }
  if (Object.keys(after).length > 0) {
    await tx
      .update(boats)
      .set({ ...(after as OwnerListingPatch), updatedAt: sql`now()` })
      .where(eq(boats.id, boatId));
  }
  return { before, after };
}
