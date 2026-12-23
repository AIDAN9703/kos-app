import type { OwnerJobKind, OwnerLineTone } from "./domain/owner-job";
import type { OwnerAnswerVia, OwnerDeclineReason } from "@/shared/domain/values";
import type { CustomerOption } from "@/features/customers/customer.types";
import type { TimelineItem } from "@/features/history/queries/events.reads";
import type { OfferProblem, OfferTerms, QuotedOffer } from "@/features/offers/offer.types";
import type { Next } from "@/features/pipeline/domain/next-move";
import type { LocalDate } from "@/shared/domain/local-time";
import type {
  BookedVia,
  BookingSource,
  BusyKind,
  CancelReason,
  CheckoutOption,
  DisputeStatus,
  LineKind,
  LostReason,
  OfferOpenTo,
  PaymentMethod,
  PaymentState,
  RefundKind,
  RefundReason,
  RefundStatus,
  RegionId,
  TripCostKind,
  TripStage,
} from "@/shared/domain/values";
import type { RuleViolation } from "@/shared/lib/errors";
import type { MoneyCardLine, PayoutHold, TripEconomics, TripMoney } from "@/shared/money";
import type { RefundablePayment } from "@/shared/money/refund-split";
import type { AttentionFlag } from "./domain/attention";
import type { TripCodeView } from "./domain/trip-code";
import type { TripViewer } from "./trip-access";

/** A charter priced from the boat's rates for the trip's length (shared/money charterFromRates). */
export interface RateCharter {
  rateId: string;
  unitCents: number;
  quantity: number;
  /** "4 hours", "2 days". */
  label: string;
}

/** The staff trip page. Money the viewer may not see (trip:view-economics) is null. */
export interface TripPageVM {
  tripId: string;
  tripRef: string;
  stage: TripStage;
  bookedVia: BookedVia;
  source: BookingSource;
  /** The next step (nextFor, the Trips list's Next rule): a gold verb, or who has the ball. */
  next: Next;
  attention: AttentionFlag[];
  customer: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    hasAccount: boolean;
    smsConsent: boolean;
  };
  staff: { userId: string; name: string } | null;
  regionId: RegionId | null;
  timezone: string;
  occasion: string | null;
  guestNotes: string | null;
  staffNotes: string | null;
  payLaterReason: string | null;
  close: {
    at: Date;
    by: string | null;
    reason: LostReason | CancelReason;
    note: string | null;
  } | null;
  hold: { kind: BusyKind; expiresAt: Date | null } | null;
  /** When the trip was created (the header's "Created … ago"). */
  createdAt: Date;
  /** When the guest agreed to the terms (the header's quiet "Terms accepted"); null before. */
  termsAcceptedAt: Date | null;
  noShow: boolean;
  /**
   * The trip's own terms (snapshots taken when it was created), for the price
   * editor and the payment schedule, plus how long a quote holds the dates.
   */
  terms: {
    serviceFeeBps: number;
    depositBps: number;
    balanceDueDays: number;
    /** A staff override of the due date; null follows balanceDueDays. */
    balanceDueOn: LocalDate | null;
    /**
     * The trip's first day in its region (the money rules' firstStartLocalDate):
     * without pay later, the latest the balance may be due (schedule-limits).
     */
    firstDay: LocalDate | null;
    /**
     * The usual deposit (the policy's): without pay later, the deposit can't
     * go below it, or below the trip's own when an admin set it lower.
     */
    normalDepositBps: number;
    quoteHoldHours: number;
  };
  boats: {
    tripBoatId: string;
    boatId: string;
    boatName: string;
    /** "Azimut 55", when the boat's make is on file. */
    model: string | null;
    image: string | null;
    /** The owner record, for admins' link to it; null for brokers. */
    ownerAccountId: string | null;
    ownerName: string;
    /** The owner as staff say it: "Bayview", "KOS fleet" (ownerShortName). */
    ownerLabel: string;
    /** The owner's phone, for admins (the owner line); null for brokers. */
    ownerPhone: string | null;
    ownerIsHouse: boolean;
    startsAt: Date;
    endsAt: Date;
    guestCount: number;
    pickupLocation: string | null;
    captain: { userId: string; name: string } | null;
    crew: { userId: string; name: string; role: string | null }[];
    ownerConfirmedAt: Date | null;
    /** How the owner answered (0091): link, portal, phone or text (AUTO: an older yes recorded on its own). */
    ownerAnsweredVia: OwnerAnswerVia | null;
    ownerConfirmationNote: string | null;
    /** Where the owner's OK stands as staff's job (ownerJob): what the owner line offers. */
    ownerJob: OwnerJobKind;
    ownerDeclineReason: OwnerDeclineReason | null;
    /** The owner line's words: "Asked 40 min ago · answer by 6:00 PM" (ownerLineWords). */
    ownerStatus: { text: string; tone: OwnerLineTone };
    removedAt: Date | null;
    removedReason: string | null;
    /** Null without trip:view-economics. */
    ownerPayCents: number | null;
    captainCostCents: number | null;
    payoutHold: PayoutHold | null;
    /** The owner's share of what KOS kept, while the pay waits on a cancellation (rule 9.3). */
    suggestedOwnerPayCents: number | null;
    importClash: boolean;
    /** The charter the boat's rates give for this length; null when no rate fits. */
    rateCharter: RateCharter | null;
    /** Owner pay from the rate's net (owner net × quantity). Null without economics or a net. */
    rateOwnerPayCents: number | null;
    /** Owner pay is set and isn't what the rate's net gives (lead decision, W3-2). */
    ownerPayDiffersFromRate: boolean;
  }[];
  lines: {
    id: string;
    kind: LineKind;
    label: string;
    quantity: number;
    unitCents: number;
    amountCents: number;
    tripBoatId: string | null;
    refundId: string | null;
    /** The catalog add-on of an ADD_ON line, so repricing keeps its cost and vendor. */
    addOnId: string | null;
    /** Set on the code's DISCOUNT line (`offer` below). A hand discount's is null. */
    offerId: string | null;
  }[];
  /** The code on the trip: its terms, for the price editor, and what staff should know. */
  offer: TripCodeView["offer"];
  /** Why a code can't be put on, changed or taken off now, or null when it can. */
  offerLocked: TripCodeView["offerLocked"];
  costs:
    | {
        id: string;
        kind: TripCostKind;
        label: string | null;
        vendor: string | null;
        amountCents: number;
        tripBoatId: string | null;
      }[]
    | null;
  money: TripMoney;
  /** KOS keeps and KOS net, with the assigned broker's estimated commission. Null without economics. */
  economics: TripEconomics | null;
  /**
   * The money card (PORTALS 8.1–8.3): the guest's lines, payments and what's
   * left; Where it goes for admins (empty for others); for the broker the
   * trip is assigned to, their one commission line; and the 8% warning.
   */
  card: {
    guest: MoneyCardLine[];
    whereItGoes: MoneyCardLine[];
    forBroker: MoneyCardLine | null;
    lowMargin: boolean;
  };
  /** The payments money can go back from (the Cancel and refund split, Refund). */
  refundables: RefundablePayment[];
  /** The price before refund credits: an owner's share after a cancel (rule 9.3). Null without economics. */
  totalBeforeCreditsCents: number | null;
  payments: {
    id: string;
    amountCents: number;
    method: PaymentMethod | null;
    state: PaymentState;
    reference: string | null;
    receivedAt: Date | null;
    recordedBy: string | null;
    stripeFeeCents: number | null;
    refundableCents: number;
    /** What a Stripe checkout paid for (deposit, full, balance); null for money recorded by hand. */
    checkoutOption: CheckoutOption | null;
    note: string | null;
    /** The payment in the Stripe Dashboard (test or live by the key). Null without economics. */
    stripeUrl: string | null;
    refunds: {
      id: string;
      kind: RefundKind;
      amountCents: number;
      status: RefundStatus;
      reason: RefundReason;
      note: string | null;
      creditCents: number;
      needsReview: boolean;
      decidedBy: string | null;
      createdAt: Date;
    }[];
    disputes: {
      id: string;
      amountCents: number;
      status: DisputeStatus;
      reason: string | null;
      evidenceDueAt: Date | null;
    }[];
  }[];
  timeline: TimelineItem[];
  viewer: TripViewer;
  /** What the page's pickers offer: the add-on catalog (price editor). */
  pickers: {
    addOns: { id: string; name: string; defaultPriceCents: number | null }[];
  };
}

/** A person who can be put on a trip boat (captains and crew pickers). */
export interface CrewOption {
  userId: string;
  name: string;
  email: string;
}

/** What the trip composer needs (create, or convert an inquiry). */
export interface ComposerVM {
  /** The inquiry being converted, or null for a new trip. */
  inquiry: {
    id: string;
    customerId: string;
    customerName: string;
    customerEmail: string | null;
    customerPhone: string | null;
    source: BookingSource;
    message: string | null;
    boatName: string | null;
    preferredDate: LocalDate | null;
    guestCount: number | null;
    budgetCents: number | null;
    /** Where and how long they asked for: the composer's slot starts from them. */
    regionId: RegionId | null;
    durationHours: number | null;
    /** The trip it already became: the page goes there instead. */
    convertedTripId: string | null;
    /**
     * Who the lead is assigned to, while its trip may still go to them (an
     * admin, or the guest's broker now: keepsLeadTrip): the trip keeps them
     * unless someone else is picked. Null otherwise.
     */
    assignee: { userId: string; name: string } | null;
  } | null;
  /**
   * The customer the trip is for, when it's known up front (an inquiry, or
   * ?customerId=), with their broker in the team's composer only.
   */
  customer: CustomerOption | null;
  prefill: {
    boat: { id: string; name: string; timezone: string; capacity: number } | null;
    startsAt: Date | null;
    endsAt: Date | null;
    guestCount: number | null;
    occasion: string | null;
    source: BookingSource;
  };
  /** The add-on catalog: a picked one is priced for its boat when the trip is saved. */
  addOns: { id: string; name: string; defaultPriceCents: number | null }[];
  viewer: {
    userId: string;
    basePath: "/admin/trips" | "/brokers/trips";
    canAssign: boolean;
    /** "I already have the owner's OK" (trip:confirm). */
    canConfirm: boolean;
    /** A discount, or a price under the rate card (trip:discount). */
    canDiscount: boolean;
    canSeeEconomics: boolean;
    canSetOwnerPay: boolean;
    /** The guest box finds only their own clients (no customer:view-all): a broker. */
    ownClientsOnly: boolean;
  };
  policy: { serviceFeeBps: number; depositBps: number; quoteHoldHours: number };
}

/** The composer's live price (previewPrice): nothing is saved. */
export interface PricePreview {
  boats: {
    index: number;
    boatName: string;
    timezone: string;
    capacity: number;
    /** KOS fleet: the owner isn't asked with the quote; staff record their OK (PORTALS 7.1). */
    ownerIsHouse: boolean;
    /** The owner as this viewer says it: "Bayview", "KOS fleet", or "the owner" for brokers. */
    ownerLabel: string;
    /** What the boat's rates give for this length, or null (price it by hand). */
    rate: RateCharter | null;
    /** The charter the lines use: by hand, else the rate. Null when there's neither. */
    charter: { unitCents: number; quantity: number; fromRate: boolean } | null;
    cleaningCents: number | null;
    /** Owner pay from the rate's net. Null without economics, for a house boat, or with no net. */
    rateOwnerPayCents: number | null;
  }[];
  lines: {
    kind: LineKind;
    label: string;
    quantity: number;
    unitCents: number;
    amountCents: number;
    boatIndex: number | null;
    /** An add-on's cost to KOS (economics viewers only, else null): the composer's "Where it goes". */
    kosCostCents: number | null;
  }[];
  serviceFeeBps: number;
  feeCents: number;
  totalCents: number;
  depositBps: number;
  depositCents: number;
  /**
   * The code typed in the composer: what it takes off (its line is in `lines`), or why it doesn't
   * work, which refuses the save if it's sent. Null without one. Never in `warnings`.
   */
  offer: QuotedOffer | null;
  /** Who that offer is for, while the code works. */
  offerOpenTo: OfferOpenTo | null;
  /** Rule checks (5.4) and pricing problems. Hard ones stop the save; warnings are acknowledged. */
  warnings: RuleViolation[];
}

/** Who on file a guest typed into the composer already is, and which of the two they typed says so. */
export interface TypedGuest {
  by: "email" | "phone";
  guest: CustomerOption;
}

/** A code typed in the price editor, checked before it's saved (checkTripOffer). */
export type TripOfferCheck =
  | {
      ok: true;
      /** What the live total passes to draftLines. */
      terms: OfferTerms;
      /** Who the offer is for. Null for the code the trip already has. */
      openTo: OfferOpenTo | null;
      note: string | null;
    }
  | ({ ok: false } & OfferProblem);

/**
 * What a trip or staff-payment action returns. A change that only broke
 * warnings comes back with them, so the page can ask "continue anyway?" and
 * send it again with acknowledgeWarnings.
 */
export type TripActionResult<T = undefined> =
  | { success: true; data: T; message?: string }
  | {
      success: false;
      error: string;
      /** Set when every broken rule is a warning: resubmit with acknowledgeWarnings. */
      warnings?: RuleViolation[];
      fieldErrors?: Record<string, string[]>;
    };
