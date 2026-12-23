import type { CustomerRef } from "@/features/customers/customer.types";
import type { trips, tripBoats, tripCosts, tripLines } from "@/database/schema";
import type { BookingSource, RegionId, StaffAnswerVia, TripStage } from "@/shared/domain/values";
import type { AttentionFlag } from "./domain/attention";

export type TripRow = typeof trips.$inferSelect;
export type TripBoatRow = typeof tripBoats.$inferSelect;
export type TripLineRow = typeof tripLines.$inferSelect;
export type TripCostRow = typeof tripCosts.$inferSelect;

/** One boat for a new trip, or added to one. */
export interface TripBoatInput {
  boatId: string;
  startsAt: Date;
  endsAt: Date;
  guestCount: number;
  pickupLocation?: string | null;
}

/**
 * An add-on picked for a trip. A catalog add-on has an addOnId (its price
 * comes from the catalog unless unitCents is given); a one-off has a label.
 * boatIndex places it on a boat of a trip that doesn't exist yet.
 */
export interface AddOnSelection {
  tripBoatId: string | null;
  boatIndex?: number;
  addOnId: string | null;
  label?: string;
  quantity: number;
  unitCents?: number;
}

export interface PriceTripInput {
  tripId: string;
  boats: {
    tripBoatId: string;
    charterUnitCents?: number;
    charterQuantity?: number;
    useRate?: boolean;
    cleaningCents?: number | null;
    ownerPayCents?: number | null;
  }[];
  addOns: AddOnSelection[];
  /**
   * The code on the trip: left out keeps it, null takes it off, text claims it (claimOffer).
   * It isn't a hand discount: whoever may price the trip may type one that exists.
   */
  offerCode?: string | null;
  /** A discount given by hand (trip:discount). The code's is never in it. */
  discountCents?: number;
  other?: { tripBoatId?: string | null; label: string; cents: number }[];
  notifyGuest?: boolean;
  acknowledgeWarnings?: boolean;
}

/** The trip's code by itself: null takes it off, text claims it (changeTripCode). */
export interface ChangeTripCodeInput {
  tripId: string;
  offerCode: string | null;
}

export interface CreateTripInput {
  customer: CustomerRef;
  boats: TripBoatInput[];
  source: BookingSource;
  inquiryId?: string | null;
  staffUserId?: string | null;
  occasion?: string | null;
  guestNotes?: string | null;
  staffNotes?: string | null;
  price?: Omit<PriceTripInput, "tripId" | "boats"> & {
    boats?: {
      boatIndex: number;
      charterUnitCents?: number;
      useRate?: boolean;
      cleaningCents?: number | null;
      ownerPayCents?: number | null;
    }[];
  };
  send?: { email: boolean; sms: boolean; holdHours?: number } | null;
  /**
   * "I already have the owner's OK" (PORTALS 7.2.2): recorded for every Ask
   * boat with the send, so the quote goes now. Without it, sending asks the
   * owners first (Ask {owner} and send).
   */
  ownerOk?: { via: StaffAnswerVia; note?: string | null } | null;
  acknowledgeWarnings?: boolean;
}

/** A guest's request to book or Instant Book: one boat. */
export interface GuestTripInput {
  boat: TripBoatInput;
  addOns: AddOnSelection[];
  occasion?: string | null;
  guestNotes?: string | null;
  smsConsent?: boolean;
  /** A code to take off the price. One that doesn't work refuses the booking. */
  offerCode?: string | null;
  /**
   * The total on the guest's screen (BoatQuote.totalCents; 0 while it had no price). When the
   * server's isn't the same, nothing is booked (PRICE_CHANGED).
   */
  expectedTotalCents: number;
  /** The guest ticked "I agree to the Terms" (the door requires it). */
  terms: TermsAgreed;
}

/**
 * Where a guest's "I agree to the Terms" came from, as the request carried it
 * (null when it didn't). Recorded on the trip with the time, the login and
 * TERMS_VERSION (recordTermsAccepted).
 */
export interface TermsAgreed {
  ip: string | null;
  userAgent: string | null;
}

/**
 * What reserveIfPaid did (ARCHITECTURE 4.2). "confirmed": it reserved the trip,
 * and every boat already had its owner's OK and a captain, so it's Confirmed too.
 */
export type ReserveOutcome =
  | "reserved"
  | "confirmed"
  | "unchanged"
  | "slot_taken"
  | "not_enough"
  | "not_open";

export interface TripListFilters {
  stages?: TripStage[];
  /** "me", "unassigned", or a staff user id. */
  staff?: "me" | "unassigned" | string;
  regionId?: RegionId;
  from?: Date;
  to?: Date;
  text?: string;
  boatId?: string;
  customerId?: string;
  attention?: AttentionFlag;
  sort?: "start" | "created" | "updated";
  page: number;
  pageSize: number;
}
