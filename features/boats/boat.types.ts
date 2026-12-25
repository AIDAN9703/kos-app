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
import type { RegionId } from "@/shared/domain/values";

type BoatRow = typeof boats.$inferSelect;

// ========================================
// PUBLIC (anyone, active boats only)
// ========================================

/**
 * Boat columns anyone may see on a listing. Everything else stays internal: the
 * boarding details and parking (dockInfo, parkingInfo) can hold a gate code, so
 * only the guest's own trip carries them.
 */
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
  "sleeps",
  "features",
  "safetyEquipment",
  "mainImage",
  "galleryImages",
  "cleaningFeeCents",
  "locationLabel",
  "dayCharter",
  "termCharter",
  "instantBook",
  "fuelIncluded",
  "rules",
  "cancellationPolicy",
  "minRentalHours",
  "advanceNoticeHours",
  "operatingStartMinute",
  "operatingEndMinute",
  "turnaroundMinutes",
] as const satisfies readonly (keyof BoatRow)[];

/** An add-on the boat currently offers, at its effective price. */
export type PublicBoatAddOn = Pick<
  ResolvedBoatAddOn,
  | "id"
  | "addOnId"
  | "name"
  | "description"
  | "category"
  | "priceCents"
  | "isComplimentary"
  | "imageUrl"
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
    /** Where the boat is kept (its pin on the map); null when none is set. */
    latitude: number | null;
    longitude: number | null;
    /** The all-in "from" price (rule 4.1); null without a rate. */
    fromCents: number | null;
    boatAddOns: PublicBoatAddOn[];
  };

/** A listing card: search results, the featured fleet, term charters. */
export type BoatCard = Pick<
  BoatRow,
  | "id"
  | "name"
  | "displayTitle"
  | "mainImage"
  | "galleryImages"
  | "locationLabel"
  | "capacity"
  | "lengthFt"
  | "instantBook"
> & {
  regionId: RegionId | null;
  /** The all-in "from" price (rule 4.1), in cents; null when the boat has no rate. */
  fromCents: number | null;
  /** The lowest guest price per hour, in dollars (0 without an hourly rate). Kept for the home page reel. */
  startingHourlyRate: number;
};

/** A listed boat as Marketing writes about it: what its public page says, and nothing internal. */
export interface MarketingBoat {
  id: string;
  /** What its page calls it. */
  name: string;
  category: string;
  make: string | null;
  model: string | null;
  lengthFt: number | null;
  capacity: number;
  location: string | null;
  regionId: RegionId | null;
  /** The "from" price its page shows (rule 4.1), and what it buys: "4 hours"; null without a rate. */
  from: { cents: number; lasts: string } | null;
  features: string[];
  description: string | null;
  imageUrl: string | null;
  /** The rest of its photos. */
  gallery: string[];
  listedAt: Date;
}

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
  /** The boat's region's zone: trip times are entered and shown in the boat's local time. */
  timezone: string | null;
}

// ========================================
// FLEET MANAGEMENT (boat:edit — admins)
// ========================================

/** A row in the admin boats table. */
export type BoatListItem = Pick<
  BoatRow,
  | "id"
  | "name"
  | "category"
  | "capacity"
  | "lengthFt"
  | "active"
  | "featured"
  | "mainImage"
  | "createdAt"
  | "ownerAccountId"
  | "locationLabel"
> & {
  regionId: RegionId | null;
  ownerName: string | null;
  ownerIsHouse: boolean;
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
  /**
   * Whether the Owner column says anything for the boats the filters find
   * (every page, not just this one): it differs between them, or names one
   * owner the filters don't already. Only KOS fleet boats, or one owner's
   * boats filtered by that owner, would say the same on every row.
   */
  columns: { owner: boolean };
  /** Every region that holds a boat, whatever the filters: the region filter offers these even when they're off. */
  regionsWithBoats: RegionId[];
}

/**
 * Everything about a boat for staff: its columns, rates with nets, add-ons,
 * owner and map point. For a viewer without trip:view-economics the markup,
 * the owner's nets and the add-ons' costs and vendors are blank (getBoatDetail).
 */
export interface BoatDetail
  extends Omit<BoatRow, "regionId" | "timezone" | "markupPercent">,
    BoatMakeAndModel {
  regionId: RegionId | null;
  /** The region's time zone (America/New_York while the boat has no region). */
  timezone: string;
  /** The margin on the owner's net; null without trip:view-economics. */
  markupPercent: number | null;
  rates: BoatRateRow[];
  /** Add-ons this boat offers (joined with the catalog), active or not. */
  boatAddOns: ResolvedBoatAddOn[];
  locationCoordinates: {
    lat: number;
    lng: number;
  } | null;
  /** The owner account it belongs to (KOS fleet until its owner is set up). */
  ownerAccountName: string | null;
  ownerIsHouse: boolean;
}
