/**
 * Boat shapes, one per audience. The data layer (boat.data.ts) returns these
 * and nothing wider: the public never gets owner, insurance, registration,
 * margin or owner-net fields, and only fleet managers see owner nets.
 *
 * Prices are integer cents from boat_rate (rule 3), and the "from" price is
 * all-in: the cheapest rate, the cleaning fee and the service fee (rule 4.1).
 */

import type { boats } from "@/database/schema";
import type { ResolvedBoatAddOn } from "@/features/add-ons/add-on.types";
import type { BoatRateRow } from "@/features/boats/boat-rates.types";
import type { RateUnit, RegionId } from "@/shared/domain/values";

type BoatRow = typeof boats.$inferSelect;

// ========================================
// PUBLIC (anyone, active boats only)
// ========================================

/** Boat columns anyone may see on a listing. Everything else stays internal. */
export const PUBLIC_BOAT_FIELDS = [
  "id",
  "name",
  "displayTitle",
  "description",
  "category",
  "capacity",
  "yearBuilt",
  "lengthFt",
  "bathrooms",
  "showers",
  "sleeps",
  "range",
  "features",
  "safetyEquipment",
  "mainImage",
  "galleryImages",
  "cleaningFeeCents",
  "locationLabel",
  "availableDestinations",
  "dockInfo",
  "parkingInfo",
  "crewRequired",
  "crewIncluded",
  "dayCharter",
  "termCharter",
  "minimumCharterDays",
  "instantBook",
  "fuelIncluded",
  "rules",
  "specialInstructions",
  "cancellationPolicy",
  "minRentalHours",
  "advanceNoticeHours",
  "operatingStartMinute",
  "operatingEndMinute",
  "turnaroundMinutes",
] as const satisfies readonly (keyof BoatRow)[];

/** An active rate as guests see it: a length and its price, never the owner's net. */
export interface PublicBoatRate {
  id: string;
  unit: RateUnit;
  quantity: number;
  guestPriceCents: number;
  label: string | null;
}

/**
 * @deprecated The old booking flow's tier (dollars, by hours), worked out
 * from boat_rate with the same ids. Only features/bookings reads it; wave 4
 * deletes both.
 */
export interface BoatTier {
  id: string;
  boatId: string;
  hours: number;
  /** Dollars. */
  price: number;
  name: string | null;
  description: string | null;
  isDefault: boolean | null;
}

/** An add-on the boat currently offers, at its effective price. */
export type PublicBoatAddOn = Pick<
  ResolvedBoatAddOn,
  "id" | "addOnId" | "name" | "description" | "category" | "priceCents" | "isComplimentary" | "imageUrl"
>;

/** A boat's make and model names, from the boat_make / boat_model catalog. */
export interface BoatMakeAndModel {
  make: string | null;
  model: string | null;
}

/** The boat page and the booking flow. */
export type PublicBoat = Pick<BoatRow, (typeof PUBLIC_BOAT_FIELDS)[number]> &
  BoatMakeAndModel & {
    regionId: RegionId | null;
    /** The region's time zone: the boat's clock. */
    timezone: string;
    rates: PublicBoatRate[];
    /** The all-in "from" price (rule 4.1); null without a rate. */
    fromCents: number | null;
    boatAddOns: PublicBoatAddOn[];
    /** @deprecated features/bookings only (wave 4): `rates` as dollar tiers. */
    pricingTiers: BoatTier[];
    /** @deprecated features/bookings only (wave 4): cleaningFeeCents in dollars. */
    cleaningFee: number | null;
    /** @deprecated features/bookings only (wave 4): no security deposit any more. */
    depositAmount: number | null;
    /** @deprecated features/bookings only (wave 4): always USD. */
    currency: string;
  };

/** A listing card: search results, the featured fleet, term charters. */
export type BoatCard = Pick<
  BoatRow,
  "id" | "name" | "displayTitle" | "mainImage" | "galleryImages" | "locationLabel" | "capacity" | "instantBook"
> & {
  /** The all-in "from" price (rule 4.1), in cents; null when the boat has no rate. */
  fromCents: number | null;
  /** The lowest guest price per hour, in dollars (0 without an hourly rate). Kept for the home page reel. */
  startingHourlyRate: number;
};

/** A search map pin. */
export interface BoatLocation {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  category: string;
  /** The all-in "from" price, in dollars (0 without a rate). */
  price: number;
  imageUrl?: string;
  // For grouped markers
  count?: number;
  groupedBoats?: BoatLocation[];
}

// ========================================
// STAFF (boat:view — admins and brokers)
// ========================================

/** A boat in the staff pickers (trip composer, trip page). */
export interface BoatForAdminSelect {
  id: string;
  name: string;
  mainImage: string | null;
  capacity: number;
  locationLabel: string | null;
  /** Dollars (cleaning_fee_cents ÷ 100). */
  cleaningFee: number | null;
  /** Always null: boats have no security deposit any more. */
  depositAmount: number | null;
  crewRequired: boolean | null;
  /** The boat's region's zone: trip times are entered and shown in the boat's local time. */
  timezone: string | null;
}

// ========================================
// FLEET MANAGEMENT (boat:edit — admins)
// ========================================

/** A row in the admin boats table. */
export type BoatListItem = Pick<
  BoatRow,
  "id" | "name" | "category" | "capacity" | "lengthFt" | "active" | "featured" | "mainImage" | "createdAt" | "ownerAccountId"
> & {
  regionId: RegionId | null;
  ownerName: string | null;
  /** The cheapest active rate's guest price, in cents. */
  fromCents: number | null;
  /** An owner listing staff haven't turned on yet. */
  awaitingSetup: boolean;
};

export interface PaginatedBoatsResponse {
  boats: BoatListItem[];
  totalCount: number;
  page: number;
  limit: number;
  totalPages: number;
}

/** Everything about a boat for staff: its columns, rates with nets, add-ons, owner and map point. */
export interface BoatDetail extends Omit<BoatRow, "regionId" | "timezone">, BoatMakeAndModel {
  regionId: RegionId | null;
  /** The region's time zone (America/New_York while the boat has no region). */
  timezone: string;
  rates: BoatRateRow[];
  /** Add-ons this boat offers (joined with the catalog), active or not. */
  boatAddOns: ResolvedBoatAddOn[];
  locationCoordinates: {
    lat: number;
    lng: number;
  } | null;
  /** The owner account it belongs to (KOS Yachts until its owner is set up). */
  ownerAccountName: string | null;
  ownerIsHouse: boolean;
}
