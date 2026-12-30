import type { ApiBoat, ApiBoatCard, ApiBoatList, ApiRegion } from "@/features/boats/boat-api.types";
import type { BoatCard, PublicBoat } from "@/features/boats/boat.types";
import type { BoatBookingOptions } from "@/features/trips/my-trips.types";
import type { RegionId } from "@/shared/domain/values";

/**
 * The public boats API's shapes (boat-api.types.ts), made from what the public
 * pages read. Every field is copied by name: anything a boat row gains later
 * stays out of the app until it's added here.
 */

type RegionNames = ReadonlyMap<RegionId, string>;

/** Region names by id, from the regions the API offers or the region choices. */
export function regionNames(regions: readonly { id: RegionId; name: string }[]): RegionNames {
  return new Map(regions.map((r) => [r.id, r.name]));
}

function regionOf(regionId: RegionId | null, names: RegionNames): ApiBoatCard["region"] {
  if (!regionId) return null;
  return { id: regionId, name: names.get(regionId) ?? regionId };
}

/** The main photo first, then the gallery, without blanks or repeats. */
export function boatPhotos(
  mainImage: string | null,
  galleryImages: readonly string[] | null
): string[] {
  const photos = [mainImage, ...(galleryImages ?? [])].filter(
    (url): url is string => !!url?.trim()
  );
  return [...new Set(photos)];
}

/** The regions the boats list filters by: switched on, with live boats, in their order. */
export function apiRegions(
  regions: readonly { id: RegionId; name: string; isActive: boolean; liveBoatCount: number }[]
): ApiRegion[] {
  return regions
    .filter((r) => r.isActive && r.liveBoatCount > 0)
    .map((r) => ({ id: r.id, name: r.name, boatCount: r.liveBoatCount }));
}

export function toApiBoatCard(card: BoatCard, names: RegionNames): ApiBoatCard {
  return {
    id: card.id,
    name: card.name,
    title: card.displayTitle?.trim() || null,
    photo: boatPhotos(card.mainImage, card.galleryImages)[0] ?? null,
    region: regionOf(card.regionId, names),
    location: card.locationLabel,
    guests: card.capacity,
    lengthFt: card.lengthFt,
    instantBook: card.instantBook,
    fromCents: card.fromCents,
  };
}

export function toApiBoatList(input: {
  cards: BoatCard[];
  total: number;
  page: number;
  pageSize: number;
  regions: ApiRegion[];
  /** Names for boats in a region the filter doesn't offer (switched off). */
  names: RegionNames;
}): ApiBoatList {
  const names = new Map([...input.names, ...regionNames(input.regions)]);
  return {
    boats: input.cards.map((card) => toApiBoatCard(card, names)),
    page: input.page,
    pageSize: input.pageSize,
    total: input.total,
    totalPages: Math.ceil(input.total / input.pageSize),
    regions: input.regions,
  };
}

/**
 * One boat, as its public page shows it. Rates come from the booking form's
 * options (each length priced before the service fee), and only when the page would offer
 * them: a boat that can't be booked online shows a question form instead.
 */
export function toApiBoat(
  boat: PublicBoat,
  options: BoatBookingOptions | null,
  names: RegionNames,
  siteUrl: string
): ApiBoat {
  const bookable = options?.bookable ? options.rates : null;
  return {
    id: boat.id,
    name: boat.name,
    title: boat.displayTitle?.trim() || null,
    description: boat.description?.trim() || null,
    category: boat.category,
    photos: boatPhotos(boat.mainImage, boat.galleryImages),
    region: regionOf(boat.regionId, names),
    location: boat.locationLabel,
    guests: boat.capacity,
    lengthFt: boat.lengthFt,
    sleeps: boat.sleeps,
    yearBuilt: boat.yearBuilt,
    make: boat.make,
    model: boat.model,
    included: {
      // Every boat comes with its captain and crew (the page's "Captain & crew included" pill).
      crew: true,
      fuel: !!boat.fuelIncluded,
      features: boat.features ?? [],
    },
    instantBook: boat.instantBook,
    bookOnline: bookable !== null,
    fromCents: boat.fromCents,
    rates: (bookable ?? []).map((r) => ({
      id: r.rateId,
      label: r.label,
      unit: r.unit,
      quantity: r.quantity,
      priceCents: r.priceCents,
    })),
    cleaningFeeCents: boat.cleaningFeeCents,
    minRentalHours: boat.minRentalHours,
    webUrl: `${siteUrl.replace(/\/+$/, "")}/boats/${boat.id}`,
  };
}
