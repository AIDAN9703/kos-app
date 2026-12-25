import type { RegionId } from "@/shared/domain/values";
import type { ListingStepId } from "./listing.constants";

export type ListingStatus = "DRAFT" | "IN_REVIEW" | "CHANGES_REQUESTED" | "APPROVED";

/**
 * One hourly trip length (a boat_rate), in dollars: the guest price it's
 * listed at (before the Service fee), and the owner's net (null before it's
 * set). Both null for a Manager, who sees no money (rule 11.5).
 */
export type ListingTrip = { hours: number; price: number | null; ownerRate: number | null };

/** How a guest price follows the owner's net (rule 3.2): net + markup, rounded up. */
export interface ListingPricing {
  markupPercent: number;
  roundingCents: number;
}

/** One self-listed boat as the listing's queries read it. */
export interface ListingRecord {
  id: string;
  status: ListingStatus;
  active: boolean;
  reviewNote: string | null;
  submittedAt: Date | null;

  category: string;
  make: string | null;
  model: string | null;
  yearBuilt: number | null;
  lengthFt: number;
  capacity: number;

  locationLabel: string | null;
  dockInfo: string | null;
  parkingInfo: string | null;
  /** The label's point on the map; null for a place typed in without picking a suggestion. */
  locationCoordinates: { lat: number; lng: number } | null;
  /**
   * Where KOS runs the boat. Null with a locationLabel is another location (the team follows up);
   * null without one isn't answered yet (regionAnswer).
   */
  regionId: RegionId | null;
  regionName: string | null;
  /** The region's zone (New York until there is one). */
  timezone: string;

  /** Cover first, then the gallery. */
  images: string[];

  name: string;
  displayTitle: string | null;
  description: string | null;
  features: string[];
  sleeps: number | null;
  bathrooms: number | null;

  /** Active trip lengths: what the owner earns and what guests are listed at, in dollars. */
  trips: ListingTrip[];
  captainArrangement: string | null;
  fuelIncluded: boolean;
  /** KOS's markup on the owner's rates, percent (staff set it before turning the listing on). */
  markupPercent: number;

  rules: string | null;
  cancellationPolicy: string | null;

  hullId: string | null;
  registrationNumber: string | null;
  insuranceInfo: string | null;
  /** The end of its last day on the boat's clock. */
  insuranceExpiry: Date | null;
}

/**
 * One self-listed boat as the owner's listing flow sees it. The Owner role
 * sees and sets the money; a Manager gets the trip lengths without amounts
 * and no pricing (rule 11.5), and can't send or delete the listing.
 */
export interface ListingDraft extends Omit<ListingRecord, "markupPercent"> {
  /** The Owner role: sees the money, sets the trips, sends and deletes the listing. */
  canSeeMoney: boolean;
  /** Null for a Manager. */
  pricing: ListingPricing | null;
}

export type StepProgress = Record<Exclude<ListingStepId, "review">, boolean>;
