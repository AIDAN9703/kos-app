import { and, asc, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boatMakes, boatModels, boats, regions } from "@/database/schema";
import { DEFAULT_TIMEZONE } from "@/features/trips/queries/trip-sql";
import type { OwnerApproval, RegionId } from "@/shared/domain/values";
import type { OwnerBoat, OwnerBoatDetail } from "../owner.types";

/**
 * Reads for the owner portal, each filtered on one owner account. Not
 * access-checked: owner.data.ts passes an account the signed-in person
 * belongs to (never one from the URL). Nothing here reads a guest price.
 */

const boatColumns = {
  id: boats.id,
  name: boats.name,
  displayTitle: boats.displayTitle,
  category: boats.category,
  active: boats.active,
  managedBy: boats.managedBy,
  listingStatus: boats.listingStatus,
  reviewNote: boats.listingReviewNote,
  insuranceExpiry: boats.insuranceExpiry,
  photoCount: sql<number>`((${boats.mainImage} is not null)::int + coalesce(array_length(${boats.galleryImages}, 1), 0))::int`,
  mainImage: boats.mainImage,
  locationLabel: boats.locationLabel,
  regionId: boats.regionId,
  timezone: regions.timezone,
  capacity: boats.capacity,
  lengthFt: boats.lengthFt,
  make: boatMakes.name,
  model: boatModels.name,
  yearBuilt: boats.yearBuilt,
};

async function selectBoats(q: Queryable, where: SQL | undefined) {
  return q
    .select(boatColumns)
    .from(boats)
    .leftJoin(regions, eq(regions.id, boats.regionId))
    .leftJoin(boatMakes, eq(boatMakes.id, boats.makeId))
    .leftJoin(boatModels, eq(boatModels.id, boats.modelId))
    .where(where)
    .orderBy(desc(boats.active), asc(boats.name));
}

type BoatRow = Awaited<ReturnType<typeof selectBoats>>[number];

/** Owners see the listing title when there is one, like guests do. */
function toOwnerBoat({ displayTitle, name, timezone, regionId, ...rest }: BoatRow): OwnerBoat {
  return {
    ...rest,
    name: displayTitle || name,
    regionId: regionId as RegionId | null,
    timezone: timezone ?? DEFAULT_TIMEZONE,
  };
}

/** The account's boats: live ones first, then A to Z. */
export async function listOwnerBoats(q: Queryable, ownerAccountId: string): Promise<OwnerBoat[]> {
  const rows = await selectBoats(q, eq(boats.ownerAccountId, ownerAccountId));
  return rows.map(toOwnerBoat);
}

/** One of the account's boats, with its description; another account's boat is a miss. */
export async function getOwnerBoat(
  q: Queryable,
  ownerAccountId: string,
  boatId: string
): Promise<Omit<OwnerBoatDetail, "rates" | "blocks"> | null> {
  const [row] = await q
    .select({
      ...boatColumns,
      description: boats.description,
      features: boats.features,
      safetyEquipment: boats.safetyEquipment,
      galleryImages: boats.galleryImages,
      sleeps: boats.sleeps,
      bathrooms: boats.bathrooms,
      insuranceInfo: boats.insuranceInfo,
      insuranceDocumentUrl: boats.insuranceDocumentUrl,
      ownerApproval: boats.ownerApproval,
      instantBook: boats.instantBook,
    })
    .from(boats)
    .leftJoin(regions, eq(regions.id, boats.regionId))
    .leftJoin(boatMakes, eq(boatMakes.id, boats.makeId))
    .leftJoin(boatModels, eq(boatModels.id, boats.modelId))
    .where(and(eq(boats.id, boatId), eq(boats.ownerAccountId, ownerAccountId)))
    .limit(1);
  if (!row) return null;
  const {
    description,
    features,
    safetyEquipment,
    galleryImages,
    sleeps,
    bathrooms,
    insuranceInfo,
    insuranceDocumentUrl,
    ownerApproval,
    instantBook,
    ...boat
  } = row;
  return {
    ...toOwnerBoat(boat),
    listingName: { name: boat.name, displayTitle: boat.displayTitle },
    description,
    features,
    safetyEquipment: safetyEquipment ?? [],
    photos: [boat.mainImage, ...(galleryImages ?? [])].filter((p): p is string => Boolean(p)),
    sleeps,
    bathrooms,
    insuranceInfo,
    insuranceDocumentUrl,
    ownerApproval: ownerApproval as OwnerApproval,
    instantBook,
  };
}

/** Boat id → the name owners and guests see (the listing title when there is one). */
export async function boatTitles(q: Queryable, boatIds: string[]): Promise<Map<string, string>> {
  if (boatIds.length === 0) return new Map();
  const rows = await q
    .select({ id: boats.id, name: boats.name, displayTitle: boats.displayTitle })
    .from(boats)
    .where(inArray(boats.id, [...new Set(boatIds)]));
  return new Map(rows.map((r) => [r.id, r.displayTitle || r.name]));
}
