/**
 * The public boats API (`/api/v1/boats`, docs/MOBILE.md): what the KOS Yachts
 * app reads. Version 1 is read-only and carries only what the public boat
 * pages already show. Each shape lists its fields one by one
 * (domain/boat-api.ts), so a new boat column never reaches the app by itself.
 *
 * Money is integer cents in USD. "From" prices and rate prices are the
 * charter and cleaning, before the service fee (rule 4.1).
 */

import type { RateUnit, RegionId } from "@/shared/domain/values";

/** A region with live boats: a filter the boats list offers. */
export interface ApiRegion {
  id: RegionId;
  name: string;
  /** Live boats in the region (before any other filter). */
  boatCount: number;
}

/** A boat in the list. */
export interface ApiBoatCard {
  id: string;
  name: string;
  /** The listing's headline, when staff set one; the app shows it before the name. */
  title: string | null;
  /** The main photo (or the first gallery photo). */
  photo: string | null;
  region: { id: RegionId; name: string } | null;
  /** Where it leaves from, e.g. "Miami Beach, FL". */
  location: string | null;
  guests: number;
  lengthFt: number;
  instantBook: boolean;
  /** The "from" price, before the service fee; null when the boat has no rate yet. */
  fromCents: number | null;
}

/** GET /api/v1/boats */
export interface ApiBoatList {
  boats: ApiBoatCard[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  /** Regions with live boats, in their order: the region filter's choices. */
  regions: ApiRegion[];
}

/** One length the guest can book, priced before the service fee. */
export interface ApiBoatRate {
  id: string;
  /** "4 hours", "1 day", or the rate's own label. */
  label: string;
  unit: RateUnit;
  quantity: number;
  priceCents: number;
}

/** GET /api/v1/boats/[id] */
export interface ApiBoat extends Omit<ApiBoatCard, "photo"> {
  description: string | null;
  category: string;
  /** Every photo, the main one first. */
  photos: string[];
  sleeps: number | null;
  yearBuilt: number | null;
  make: string | null;
  model: string | null;
  included: {
    /** A captain and crew come with the boat. */
    crew: boolean;
    fuel: boolean;
    /** Features and amenities, as the boat page lists them. */
    features: string[];
  };
  /** Bookable online now; false means the web page takes a question instead. */
  bookOnline: boolean;
  /** Empty when the boat can't be booked online. */
  rates: ApiBoatRate[];
  cleaningFeeCents: number | null;
  minRentalHours: number | null;
  /** The boat's page on the website, where it's booked. */
  webUrl: string;
}
