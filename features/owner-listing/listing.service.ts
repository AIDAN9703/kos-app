import "server-only";

import { and, asc, eq, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/database/client";
import {
  boatMakes,
  boatModels,
  boatRates,
  boats,
  ownerAccountMembers,
  regions,
} from "@/database/schema";
import { UserFacingError } from "@/shared/lib/errors";
import { boatOfMember } from "@/features/owner-accounts/owner-accounts.service";
import { MAX_OPEN_DRAFTS } from "./listing.constants";
import type { ListingRecord, ListingStatus, ListingTrip } from "./listing.types";
import { DEFAULT_TIMEZONE } from "@/shared/domain/local-time";

type NewBoat = typeof boats.$inferInsert;

/**
 * Queries for self-listed boats (the kept CRUD style: this service is the
 * listing's query layer). Owner functions are filtered on "the boat belongs
 * to an owner account the caller is in" AND managed_by = OWNER, so nobody can
 * touch a KOS-managed boat (whose prices KOS sets) or another owner's. Not
 * access-checked here: callers go through listing.data.ts. Trips and prices
 * are boat_rate rows, written by the saveListingTrips use case; sending it to
 * KOS is the submitListing use case; turning a listing on is staff's, in the
 * boat form (updateBoatBookingSettings).
 */

const listingColumns = {
  id: boats.id,
  status: boats.listingStatus,
  active: boats.active,
  reviewNote: boats.listingReviewNote,
  submittedAt: boats.listingSubmittedAt,
  category: boats.category,
  make: boatMakes.name,
  model: boatModels.name,
  yearBuilt: boats.yearBuilt,
  lengthFt: boats.lengthFt,
  capacity: boats.capacity,
  locationLabel: boats.locationLabel,
  latitude: sql<number | null>`ST_Y(${boats.location}::geometry)`.mapWith(Number),
  longitude: sql<number | null>`ST_X(${boats.location}::geometry)`.mapWith(Number),
  dockInfo: boats.dockInfo,
  parkingInfo: boats.parkingInfo,
  regionId: boats.regionId,
  regionName: regions.name,
  timezone: regions.timezone,
  mainImage: boats.mainImage,
  galleryImages: boats.galleryImages,
  name: boats.name,
  displayTitle: boats.displayTitle,
  description: boats.description,
  features: boats.features,
  sleeps: boats.sleeps,
  bathrooms: boats.bathrooms,
  captainArrangement: boats.captainArrangement,
  fuelIncluded: boats.fuelIncluded,
  markupPercent: boats.markupPercent,
  rules: boats.rules,
  cancellationPolicy: boats.cancellationPolicy,
  hullId: boats.hullId,
  registrationNumber: boats.registrationNumber,
  insuranceInfo: boats.insuranceInfo,
  insuranceExpiry: boats.insuranceExpiry,
};

/** Listings with their make and model names and their region's name and zone. */
const selectListing = () =>
  db
    .select(listingColumns)
    .from(boats)
    .leftJoin(regions, eq(regions.id, boats.regionId))
    .leftJoin(boatMakes, eq(boatMakes.id, boats.makeId))
    .leftJoin(boatModels, eq(boatModels.id, boats.modelId));
type ListingRow = Awaited<ReturnType<typeof selectListing>>[number];

function ownListing(userId: string, boatId: string): SQL {
  return and(eq(boats.id, boatId), boatOfMember(userId), eq(boats.managedBy, "OWNER"))!;
}

/** The boats' active hourly rates, shortest first: what the trips step edits. */
async function tripsFor(boatIds: string[]) {
  if (boatIds.length === 0) return new Map<string, ListingTrip[]>();
  const rows = await db
    .select({
      boatId: boatRates.boatId,
      hours: boatRates.quantity,
      guestPriceCents: boatRates.guestPriceCents,
      ownerNetCents: boatRates.ownerNetCents,
    })
    .from(boatRates)
    .where(
      and(
        inArray(boatRates.boatId, boatIds),
        eq(boatRates.isActive, true),
        eq(boatRates.unit, "HOUR")
      )
    )
    .orderBy(asc(boatRates.quantity));
  const byBoat = new Map<string, ListingTrip[]>();
  for (const row of rows) {
    const list = byBoat.get(row.boatId) ?? [];
    list.push({
      hours: row.hours,
      price: row.guestPriceCents / 100,
      ownerRate: row.ownerNetCents != null ? row.ownerNetCents / 100 : null,
    });
    byBoat.set(row.boatId, list);
  }
  return byBoat;
}

function toDraft(row: ListingRow, trips: ListingTrip[]): ListingRecord {
  const { mainImage, galleryImages, timezone, latitude, longitude, ...rest } = row;
  return {
    ...rest,
    status: row.status as ListingStatus,
    locationCoordinates:
      latitude !== null && longitude !== null ? { lat: latitude, lng: longitude } : null,
    timezone: timezone ?? DEFAULT_TIMEZONE,
    features: row.features ?? [],
    images: [mainImage, ...(galleryImages ?? [])].filter((u): u is string => Boolean(u)),
    trips,
  };
}

/** A new listing under an owner account (see owner-accounts ensureAccountFor). */
export async function createDraft(
  ownerAccountId: string,
  basics: Pick<NewBoat, "category" | "makeId" | "modelId" | "yearBuilt" | "lengthFt" | "capacity">,
  /** The boat's name until the owner gives it one: "2019 Azimut 55 Fly". */
  name: string
): Promise<string> {
  const [{ open }] = await db
    .select({ open: sql<number>`count(*)::int` })
    .from(boats)
    .where(
      and(
        eq(boats.ownerAccountId, ownerAccountId),
        eq(boats.managedBy, "OWNER"),
        eq(boats.listingStatus, "DRAFT")
      )
    );
  if (open >= MAX_OPEN_DRAFTS) {
    throw new UserFacingError(
      `You already have ${open} listings in progress. Finish or delete one in the owner portal first.`
    );
  }

  const [row] = await db
    .insert(boats)
    .values({
      ...basics,
      ownerAccountId,
      name,
      managedBy: "OWNER",
      listingStatus: "DRAFT",
      active: false,
      features: [],
    })
    .returning({ id: boats.id });
  return row.id;
}

export async function getDraft(userId: string, boatId: string): Promise<ListingRecord | null> {
  const [row] = await selectListing().where(ownListing(userId, boatId)).limit(1);
  if (!row) return null;
  const trips = await tripsFor([boatId]);
  return toDraft(row, trips.get(boatId) ?? []);
}

/** Writes allow-listed fields (the step schemas) onto the owner's own listing. */
export async function updateDraft(
  userId: string,
  boatId: string,
  {
    locationCoordinates: point,
    ...patch
  }: Partial<Omit<NewBoat, "location">> & {
    locationCoordinates?: ListingRecord["locationCoordinates"];
  }
): Promise<void> {
  const updated = await db
    .update(boats)
    .set({
      ...patch,
      // The map pin, as the staff form saves it (boat.service.ts); null clears it.
      ...(point !== undefined
        ? { location: point && sql`ST_SetSRID(ST_MakePoint(${point.lng}, ${point.lat}), 4326)` }
        : {}),
      updatedAt: new Date(),
    })
    .where(ownListing(userId, boatId))
    .returning({ id: boats.id });
  if (updated.length === 0)
    throw new UserFacingError("That listing isn't yours or no longer exists.", 404);
}

/** Owners may pull a listing that isn't live yet. */
export async function deleteDraft(userId: string, boatId: string): Promise<void> {
  const deleted = await db
    .delete(boats)
    .where(
      and(ownListing(userId, boatId), inArray(boats.listingStatus, ["DRAFT", "CHANGES_REQUESTED"]))
    )
    .returning({ id: boats.id });
  if (deleted.length === 0)
    throw new UserFacingError("Only listings that aren't submitted can be deleted.", 409);
}

/**
 * Owner pauses or resumes a listing KOS has turned on. A live boat needs a
 * region (boat_live_requires_region); setMyListingLive checks the rest before.
 */
export async function setListingLive(userId: string, boatId: string, live: boolean): Promise<void> {
  const updated = await db
    .update(boats)
    .set({ active: live, updatedAt: new Date() })
    .where(
      and(
        ownListing(userId, boatId),
        eq(boats.listingStatus, "APPROVED"),
        live ? isNotNull(boats.regionId) : undefined
      )
    )
    .returning({ id: boats.id });
  if (updated.length === 0) {
    throw new UserFacingError(
      live
        ? "Only a listing the KOS team has turned on can be shown again. Ask the team if it's been a while."
        : "Only a listing the KOS team has turned on can be hidden.",
      409
    );
  }
}

/**
 * The owner account a person's self-listed boat belongs to, and their role
 * in it. Null when it isn't theirs.
 */
export async function listingOwner(
  userId: string,
  boatId: string
): Promise<{ ownerAccountId: string; role: "OWNER" | "MANAGER" } | null> {
  const [row] = await db
    .select({ ownerAccountId: boats.ownerAccountId, role: ownerAccountMembers.role })
    .from(boats)
    .innerJoin(
      ownerAccountMembers,
      and(
        eq(ownerAccountMembers.ownerAccountId, boats.ownerAccountId),
        eq(ownerAccountMembers.userId, userId)
      )
    )
    .where(and(eq(boats.id, boatId), eq(boats.managedBy, "OWNER")))
    .limit(1);
  return row ?? null;
}

/** The boat belongs to an owner account the person is in (any boat, KOS-managed too: rule 3.4). */
export async function isMembersBoat(userId: string, boatId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: boats.id })
    .from(boats)
    .where(and(eq(boats.id, boatId), boatOfMember(userId)))
    .limit(1);
  return Boolean(row);
}
