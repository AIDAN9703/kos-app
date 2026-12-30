import type { QuotedOffer } from "@/features/offers/offer.types";
import type { LocalDate } from "@/shared/domain/local-time";
import type {
  CancelReason,
  CheckoutOption,
  LineKind,
  LostReason,
  PaymentMethod,
  PaymentState,
  PaymentStatus,
  RateUnit,
  TripStage,
} from "@/shared/domain/values";
import type { RuleViolation } from "@/shared/lib/errors";
import type { Receipt, TripMoney } from "@/shared/money";

/** A trip in the guest's list (/profile/trips). */
export interface MyTripSummary {
  tripId: string;
  tripRef: string;
  stage: TripStage;
  boatName: string;
  image: string | null;
  startsAt: Date | null;
  timezone: string;
  totalCents: number;
  balanceCents: number;
  paymentStatus: PaymentStatus;
  dueDate: LocalDate | null;
}

/**
 * A trip card on the guest's overview and trips list: the summary plus what
 * the cards and the "on the water" numbers read (the first boat's end, guests
 * and pickup, what's been paid). listMyTrips returns these.
 */
export interface MyTripCard extends MyTripSummary {
  endsAt: Date | null;
  boatId: string | null;
  guestCount: number | null;
  pickupLocation: string | null;
  /** Boats on the trip (a party of several boats is paid as one). */
  boatCount: number;
  paidCents: number;
  /** The guest can pay something now (a deposit, the full price or the balance). */
  canPay: boolean;
  /** What the card asks for when canPay: the deposit when it's offered, else the first option. */
  payNow: { option: CheckoutOption; amountCents: number } | null;
  /** The balance is past its due date (money.overdue): a booked trip, with nothing to pay later. */
  overdue: boolean;
  /** A bank payment still clearing covers the balance (balanceIsClearing). */
  clearing: boolean;
}

/** The guest's trip page (/profile/trips/[id]). */
export interface MyTripVM extends MyTripSummary {
  boats: {
    tripBoatId: string;
    boatId: string;
    name: string;
    image: string | null;
    startsAt: Date;
    endsAt: Date;
    guestCount: number;
    dockInfo: string | null;
    pickupLocation: string | null;
    lengthFt: number;
    capacity: number;
    yearBuilt: number | null;
    /** The marina or area the boat runs from, before the exact dock is set. */
    locationLabel: string | null;
    parkingInfo: string | null;
    fuelIncluded: boolean;
    /** The boat's own rules, as its listing says them. */
    rules: string | null;
    /** The captain once assigned: first name, photo and years only, never a phone or last name. */
    captain: { firstName: string; photo: string | null; yearsExperience: number | null } | null;
  }[];
  /** The price lines, the guest's wording; a boat's lines name its trip boat. */
  lines: { kind: LineKind; label: string; amountCents: number; tripBoatId: string | null }[];
  /** The code a trip with no price yet was sent with. Null once it's priced: its line is in `lines`. */
  waitingCode: string | null;
  money: TripMoney;
  /** money.overdue, beside the summary fields the status chip reads. */
  overdue: boolean;
  /**
   * Payments received (less any correction) or still clearing. With refunds,
   * the listed amounts add up to money.paidCents.
   */
  payments: {
    amountCents: number;
    method: PaymentMethod | null;
    state: PaymentState;
    receivedAt: Date | null;
  }[];
  /** Money given back: refunds (a PENDING one is on its way) and chargebacks lost (dispute). */
  refunds: {
    amountCents: number;
    status: "PENDING" | "SUCCEEDED";
    refundedAt: Date | null;
    dispute: boolean;
  }[];
  /** The option of the checkout still open at Stripe, if any ("Finish paying" picks it). */
  openCheckoutOption: CheckoutOption | null;
  holdExpiresAt: Date | null;
  occasion: string | null;
  guestNotes: string | null;
  /** "Gratuity isn't included" (rule 4.3). */
  gratuityNote: string;
  canPay: boolean;
  /** The guest hasn't agreed to the terms on this trip yet (one staff made): Pay asks for the tick. */
  termsNeeded: boolean;
  /** "The boat can't make this date. …": a boat's owner said no before anything was paid (ownerPayLock). */
  payLock: string | null;
  /** Still in Instant Book checkout: Stripe hasn't told us it's paid yet. */
  inCheckout: boolean;
  /** When a closed trip was closed, and why, in the guest's words. */
  closed: { at: Date; reason: LostReason | CancelReason; stage: "LOST" | "CANCELLED" } | null;
  confirmedAt: Date | null;
}

/** Where a returning guest's checkout stands (the ?paid= banner). */
export interface CheckoutReturn {
  state: "paid" | "clearing" | "open" | "cancelled" | "unknown";
  receipt: Receipt | null;
}

// ── Booking a boat (the boat page and /bookings/[boatId]) ────────────────────

/** One length the guest can book, priced all in (rule 4.1). */
export interface BookableRate {
  rateId: string;
  unit: RateUnit;
  quantity: number;
  /** "4 hours", "1 day", "1 week", or the rate's own label. */
  label: string;
  /** The length in hours, for HOUR rates; days for DAY; weeks × 7 for WEEK. */
  hours: number | null;
  days: number | null;
  charterCents: number;
  /** Charter + cleaning: the price shown for the length, before the service fee (rule 4.1). */
  priceCents: number;
  /** The one service fee on charter + cleaning, its own line under the price. */
  serviceFeeCents: number;
  /**
   * The guest can pay for this length now: the boat takes Instant Book and
   * the owner's pay for it is set. Otherwise it's a request (rule 5.4).
   */
  instant: boolean;
}

/** What the boat page's booking form needs about a boat, worked out on the server. */
export interface BoatBookingOptions {
  boatId: string;
  /** The region's zone: times are picked and shown in it. */
  timezone: string;
  capacity: number;
  /** Bookable at all: active, in a region, insured, with a rate. */
  bookable: boolean;
  turnaroundMinutes: number;
  advanceNoticeHours: number | null;
  operatingStartMinute: number | null;
  operatingEndMinute: number | null;
  cleaningFeeCents: number;
  rates: BookableRate[];
  /** The cheapest rate, all in (the "from" price). */
  fromCents: number | null;
}

/** The price of one boat for one time, as a guest would book it (quoteBoatPrice). */
export interface BoatQuote {
  boatId: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  guestCount: number;
  /** False when no rate covers this length: staff price it after a request. */
  priced: boolean;
  lines: { kind: LineKind; label: string; amountCents: number }[];
  totalCents: number;
  /** Nothing else holds the boat then (trips, holds, blocks, imported calendars). */
  available: boolean;
  /** It can be booked instantly: the boat takes Instant Book and has what it needs. */
  instantBook: boolean;
  /** Why it can't be booked as asked (the guest-mode rules, hard). Never the code's. */
  problems: RuleViolation[];
  /**
   * The code asked with: what it takes off (its line is in `lines`), or why it doesn't work, and
   * then the price is the one without it. Null when none was asked with.
   */
  offer: QuotedOffer | null;
}
