import type { marketingCampaigns, offers } from "@/database/schema";
import type { LocalDate } from "@/shared/domain/local-time";
import type { BookingSource, OfferOpenTo, TripStage } from "@/shared/domain/values";
import type { Bps, Cents } from "@/shared/money/types";

/** Offers: the codes guests type for money off the charter. Client-safe. */

export type OfferRow = typeof offers.$inferSelect;

// ----------------------------------------------------------------------------
// Pricing
// ----------------------------------------------------------------------------

/**
 * What a trip's code line is worked out from, read off the offer (termsOf). They can't change
 * once any trip has the offer (LOCKED_TERMS), so a reprice gives the same deal even after the
 * offer ends. Exactly one of percentBps and amountCents is set.
 */
export interface OfferTerms {
  offerId: string;
  code: string;
  percentBps: Bps | null;
  amountCents: Cents | null;
  /** Set with amountCents: the smallest charter the amount is for. */
  minCharterCents: Cents | null;
}

// ----------------------------------------------------------------------------
// Whether a code works
// ----------------------------------------------------------------------------

/** What's known about the guest a code is for. */
export interface OfferGuestFacts {
  /**
   * One of their BOOKED trips has this offer (this trip aside), or a request or quote with money on
   * it: a bank payment clearing, or dates taken before the money landed. One nobody paid doesn't count.
   */
  usedIt: boolean;
  /** Any other trip of theirs was ever booked (booked_at is set), or is a request or quote with money on it. */
  bookedBefore: boolean;
  /** They're one of the offer's picked guests. */
  picked: boolean;
}

/** Everything offerProblem decides from. */
export interface OfferFacts {
  /** Null: no offer has that code. */
  offer: Pick<
    OfferRow,
    "openTo" | "startsAt" | "endsAt" | "maxUses" | "turnedOffAt" | "minCharterCents"
  > | null;
  /**
   * Trips with the offer that aren't LOST or CANCELLED, aside from this one and this guest's own
   * that aren't booked: an open request of theirs never keeps them from their code.
   */
  used: number;
  /** Null: nobody is signed in (the public price only: a booking always has a guest). */
  guest: OfferGuestFacts | null;
  /** tripTakesCodes: false for a broker's client, a broker's trip and a booking site's trip. */
  takesCodes: boolean;
  /** The charter before any discount. Null while it has no price: the minimum isn't checked. */
  charterCents: Cents | null;
  now: Date;
}

export const OFFER_PROBLEM_REASONS = [
  "NOT_ON_THIS_TRIP", // a broker's client or trip, or a booking site's
  "NOT_VALID", // unknown, off, not started, or not picked: one answer, so codes can't be fished for
  "SIGN_IN", // for picked guests, and nobody is signed in
  "ENDED",
  "ALREADY_USED",
  "USED_UP",
  "NOT_FIRST_BOOKING",
  "UNDER_MINIMUM",
] as const;
export type OfferProblemReason = (typeof OFFER_PROBLEM_REASONS)[number];

/** Why a code doesn't work, in the guest's words. */
export interface OfferProblem {
  reason: OfferProblemReason;
  message: string;
}

/** Whether a code works, asked without taking a use of it (checkOffer). */
export type OfferCheck =
  | {
      ok: true;
      terms: OfferTerms;
      openTo: OfferOpenTo;
      endsAt: Date | null;
      /** Said beside a code that works so far: FIRST_BOOKING_NOTE when nobody is signed in. */
      note: string | null;
    }
  | ({ ok: false } & OfferProblem);

export interface CheckOfferInput {
  /** As typed: checkOffer cleans it (cleanOfferCode). */
  code: string;
  charterCents: Cents | null;
  /**
   * Null: nobody we know yet (signed out, or an email that isn't confirmed). A null customerId is a
   * login or a new guest with no customer record yet. `joins`: the mailing list's record of the same
   * person, which saving the trip makes one with theirs: an offer that one is picked for counts.
   */
  guest: { customerId: string | null; joins?: string } | null;
  /** The trip it's for, when it isn't a guest's own booking on the site. Its own use isn't counted. */
  trip?: { id: string | null; source: BookingSource; staffUserId: string | null };
  now: Date;
}

/** A trip's code its guest can't have any more: another trip of theirs used it up since it went on. */
export interface SpentCode {
  code: string;
  reason: Extract<OfferProblemReason, "ALREADY_USED" | "NOT_FIRST_BOOKING">;
  /** That other trip: "KOS-1042". For staff. */
  tripRef: string;
}

export interface ClaimOfferInput {
  /** The caller holds the trip's row: it locked it (lockTrip) or just inserted it. */
  tripId: string;
  /** As typed: claimOffer cleans it (cleanOfferCode). */
  code: string;
  /** The charter before any discount. Null when the trip has no price yet: the minimum isn't checked. */
  charterCents: Cents | null;
}

/** How much an offer has been used. */
export interface OfferUse {
  code: string;
  /** "Used": trips with it that aren't LOST or CANCELLED. The limit is on these. */
  used: number;
  /** "Booked": the ones that are Reserved, Confirmed or Completed. */
  booked: number;
  /** Null: no limit. */
  maxUses: number | null;
}

/**
 * What a guest's price says about the code they typed, in its own field: never in the price's
 * `problems`, which stop the booking. `totalCents` beside it already has the code taken off.
 */
export type QuotedOffer =
  | { ok: true; code: string; savesCents: Cents; note: string | null }
  | ({ ok: false; code: string } & OfferProblem);

/** The slim line on the boat search, a boat page, sign-up and the booking page. */
export interface OfferSiteLine {
  code: string;
  /** False: the visitor's code is over or can't be used, and `text` says why. */
  works: boolean;
  text: string;
}

// ----------------------------------------------------------------------------
// The Offers pages
// ----------------------------------------------------------------------------

/** LIVE works now. The last three are "Over". */
export const OFFER_STATUSES = ["LIVE", "COMING_UP", "ENDED", "USED_UP", "TURNED_OFF"] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

export interface OfferListItem {
  id: string;
  name: string;
  code: string;
  percentBps: Bps | null;
  amountCents: Cents | null;
  minCharterCents: Cents | null;
  openTo: OfferOpenTo;
  /** How many guests are picked; 0 unless openTo is PICKED. */
  pickedCount: number;
  startsAt: Date;
  /** "Book by" (bookByDay gives its day). */
  endsAt: Date | null;
  maxUses: number | null;
  showOnSite: boolean;
  status: OfferStatus;
  /** As OfferUse: "Used" against the limit, "Booked" Reserved or later. */
  used: number;
  booked: number;
}

export interface OffersPage {
  offers: OfferListItem[];
  /** trip:discount: may make and change offers. Without it the pages are read-only. */
  canEdit: boolean;
}

/** What the offer did, over its booked trips. */
export interface OfferMoney {
  guestsSavedCents: Cents;
  bookedCents: Cents;
  kosKeepsCents: Cents;
}

export interface OfferTripRow {
  tripId: string;
  number: number;
  guestName: string;
  stage: TripStage;
  /** When the trip was made. */
  createdAt: Date;
  savedCents: Cents;
  totalCents: Cents;
}

export interface OfferGuest {
  customerId: string;
  name: string;
  email: string | null;
}

/**
 * One offer. `money` (trip:view-economics), `trips` (trip:view-all) and `picked` (trip:discount)
 * are null for whoever lacks that permission, so all three for the Marketing level: the door leaves
 * them out, and the counts stay.
 */
export interface OfferPage extends OfferListItem {
  canEdit: boolean;
  /**
   * A trip in any stage has it, or people were emailed it (wasEmailed): its LOCKED_TERMS can't
   * change and it can't be deleted.
   */
  locked: boolean;
  /** People were emailed its code, or are about to be (wasEmailed). */
  emailed: boolean;
  createdAt: Date;
  createdByName: string | null;
  money: OfferMoney | null;
  trips: OfferTripRow[] | null;
  picked: OfferGuest[] | null;
}

/** The marketing emails that show an offer's code. */
export interface OfferEmails {
  campaigns: Pick<
    typeof marketingCampaigns.$inferSelect,
    "name" | "subject" | "status" | "scheduledAt" | "resendBroadcastId" | "updatedAt"
  >[];
  /** The welcome email has it. */
  welcome: boolean;
  /** And the welcome email is on. */
  welcomeOn: boolean;
  /** Someone got its code in a welcome email, whatever is in it now. */
  welcomeSent: boolean;
}

/** What the form sends. Days are on the team's calendar (offerStartsAt, offerEndsAt). */
export interface OfferFields {
  name: string;
  code: string;
  percentBps: Bps | null;
  amountCents: Cents | null;
  minCharterCents: Cents | null;
  openTo: OfferOpenTo;
  startsOn: LocalDate;
  /** "Book by"; null for no end. */
  bookBy: LocalDate | null;
  maxUses: number | null;
  showOnSite: boolean;
  /** With PICKED: at least one. Empty otherwise. */
  pickedCustomerIds: string[];
}
