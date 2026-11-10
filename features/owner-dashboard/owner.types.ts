import type {
  OwnerAccountRole,
  OwnerMembership,
} from "@/features/owner-accounts/owner-accounts.types";
import type {
  BlockKind,
  OwnerApproval,
  PayoutMethod,
  PayoutStatus,
  RateUnit,
  RegionId,
  TripStage,
} from "@/shared/domain/values";
import type { PayoutPosition } from "@/shared/money";

/**
 * The owner portal (/owner): what a boat owner sees about their own fleet.
 * Per trip: date, time, boat, guest count and occasion, and on charters
 * they're part of, the guest's name, email and phone and the price KOS
 * charged (A2). The owner's own pay, payouts and earnings are for the Owner
 * role only: managers see none of them (rule 11.5).
 */

/** Which owner the portal shows, and what this person may see of it. */
export interface OwnerView {
  accountId: string;
  accountName: string;
  role: OwnerAccountRole;
  /** Owners see their pay, payouts and earnings; managers don't (the guest's price they both see). */
  canSeeMoney: boolean;
  /** Every owner they belong to, for the switcher. */
  memberships: OwnerMembership[];
  /** An admin's read-only "Open as owner" (PORTALS 9.7): the portal as its Owner sees it. */
  viewOnly: boolean;
}

export interface OwnerBoat {
  id: string;
  name: string;
  category: string;
  active: boolean;
  /** KOS-managed (concierge) boats are read-only here; self-listed ones the owner edits. */
  managedBy: "KOS" | "OWNER";
  listingStatus: "DRAFT" | "IN_REVIEW" | "CHANGES_REQUESTED" | "APPROVED";
  /** What KOS asked to change, when it sent the listing back. */
  reviewNote: string | null;
  insuranceExpiry: Date | null;
  /** Cover plus gallery. */
  photoCount: number;
  mainImage: string | null;
  locationLabel: string | null;
  regionId: RegionId | null;
  /** The region's zone (New York until the boat has a region). */
  timezone: string;
  capacity: number;
  lengthFt: number;
  make: string | null;
  model: string | null;
  yearBuilt: number | null;
}

/** One of the boat's rates: a length, and (for the Owner role) the owner's net for it. */
export interface OwnerRate {
  id: string;
  unit: RateUnit;
  quantity: number;
  label: string | null;
  /** What the owner earns for this length. Null for a manager, or when it isn't set yet. */
  ownerNetCents: number | null;
  /** False: turned off. Shown as off; only the KOS team turns it back on. */
  isActive: boolean;
}

/** A block on the boat's calendar: owner use, maintenance, weather, or a plain block. */
export interface OwnerBlock {
  id: string;
  kind: BlockKind;
  startsAt: Date;
  endsAt: Date;
  note: string | null;
  /** Owners remove only the blocks their own people made; one KOS set stays until KOS lifts it. */
  canRemove: boolean;
}

export interface OwnerBoatDetail extends OwnerBoat {
  /**
   * The record's own name and its listing title, as staff edit them (`name`
   * above is the one owners see: the listing title when there is one). The
   * Listing tab hands these to BoatListingPanel, so its values are the boat's.
   */
  listingName: { name: string; displayTitle: string | null };
  description: string | null;
  features: string[];
  safetyEquipment: string[];
  /** Cover first, then the gallery. */
  photos: string[];
  sleeps: number | null;
  bathrooms: number | null;
  insuranceInfo: string | null;
  /** The uploaded policy (PDF or photo). */
  insuranceDocumentUrl: string | null;
  /** Ask before each booking, or pre-approved (Rates and rules, PORTALS 4.2). */
  ownerApproval: OwnerApproval;
  instantBook: boolean;
  rates: OwnerRate[];
  /** Blocks that haven't ended yet, soonest first. */
  blocks: OwnerBlock[];
}

/** The owner's charters as the portal groups them. */
/** REQUEST: asked (or answered) but not booked yet (PORTALS 4.1, Charters > Requests). */
export type OwnerCharterStatus = "REQUEST" | "BOOKED" | "COMPLETED" | "CANCELLED";

/** Where the owner's answer stands on one charter (PORTALS 7, 9.10–9.11). */
export interface OwnerCharterAnswer {
  state: "NOT_ASKED" | "WAITING" | "LATE" | "YES" | "NO";
  askedAt: Date | null;
  dueAt: Date | null;
  answeredAt: Date | null;
  via: "LINK" | "PORTAL" | "PHONE" | "TEXT" | "AUTO" | null;
  declineReason: "BOOKED_ELSEWHERE" | "OWNER_USE" | "MAINTENANCE" | "PRICE" | "OTHER" | null;
}

/**
 * Where the owner's pay for one charter stands, in the owner's words:
 * - BOOKED: the trip is ahead
 * - TO_BE_PAID: the trip is over and KOS still owes it
 * - HELD: in the owner's Stripe balance, released to their bank on the payout date
 * - SENDING: on its way to their bank
 * - PAID: in their bank
 * - PAID_TO_PREVIOUS: KOS paid it to the boat's previous owner (it was moved to them since)
 * - DECIDING: the trip was cancelled (or the boat dropped from it) and the team is confirming the owner's share
 * - DISPUTE: a card dispute is open on the trip
 * - ON_HOLD: the guest was refunded before the trip, and the team is settling the share
 * - NONE: nothing is owed for it
 */
export type OwnerPayState =
  | "BOOKED"
  | "TO_BE_PAID"
  | "HELD"
  | "SENDING"
  | "PAID"
  | "DISPUTE"
  | "PAID_TO_PREVIOUS"
  | "DECIDING"
  | "ON_HOLD"
  | "NONE";

/** One of the owner's boats on a trip: the guest by name (the charter page has their contact). */
export interface OwnerCharter {
  /** The trip boat. */
  id: string;
  tripRef: string;
  boatId: string;
  boatName: string;
  timezone: string;
  stage: TripStage;
  status: OwnerCharterStatus;
  /** KOS confirmed it with the owner and the crew. */
  confirmed: boolean;
  startsAt: Date;
  endsAt: Date;
  guestName: string;
  guests: number;
  occasion: string | null;
  /**
   * The owner's pay for this boat on this trip. Null for a manager, and
   * while the team decides it after a cancellation.
   */
  payoutCents: number | null;
  /** In this owner's bank so far (not what a previous owner of the boat got). 0 for a manager. */
  paidOutCents: number;
  /** In the owner's Stripe balance or on its way there. 0 for a manager. */
  heldCents: number;
  /** Null for a manager. */
  payState: OwnerPayState | null;
  /** The owner's answer: the request card, the charter page's status line. */
  answer: OwnerCharterAnswer;
}

/** One payout row as the owner sees it, with the trip it was for. */
export interface OwnerPayoutRow {
  id: string;
  /** The charter it pays (the trip boat). */
  tripBoatId: string;
  /**
   * What reached them (less anything pulled back); negative for a correction.
   * For a REVERSED row (all of it returned to KOS), the amount that went back.
   */
  amountCents: number;
  method: PayoutMethod;
  status: PayoutStatus;
  /** A correction of an earlier row that was recorded by mistake. */
  isCorrection: boolean;
  at: Date;
  tripRef: string;
  boatName: string;
  tripStartsAt: Date;
  timezone: string;
}

/** The Earnings tab's payouts: what's owed now, what's waiting in Stripe, and every payout. */
export interface MyPayoutsVM {
  owedNowCents: number;
  heldCents: number;
  history: OwnerPayoutRow[];
}

export interface OwnerKpis {
  /** Owner pay on this year's booked and completed charters. */
  earningsThisYearCents: number;
  /** Same window last year (Jan 1 → today's date), for the year-over-year delta. */
  earningsSamePeriodLastYearCents: number;
  paidOutCents: number;
  /** Paid out on this year's charters (pairs with earningsThisYearCents). */
  paidThisYearCents: number;
  /** Owed for charters that are over and not in the owner's bank yet. */
  pendingPayoutCents: number;
  /** Owner pay on charters still ahead: money already on the books. */
  bookedAheadCents: number;
  /**
   * Everything still on its way to the owner: charters that sailed and wait
   * for their payout, and the ones booked ahead. Nothing on hold.
   */
  comingToYouCents: number;
  upcomingCharters: number;
  completedThisYear: number;
  hoursThisYear: number;
  /** Share of live-boat days booked over the next 30 days, 0–100. */
  occupancyNext30: number;
  bookedDaysNext30: number;
}

export interface MonthlyPoint {
  /** "yyyy-MM" in the boat's zone. */
  key: string;
  /** "Oct": the axis label. */
  label: string;
  /** "October 2026": the tooltip label. */
  longLabel: string;
  earningsCents: number;
  charters: number;
  /** A month still ahead: its numbers are booked charters, not finished ones. */
  future?: boolean;
}

export interface BoatPerformance {
  boatId: string;
  boatName: string;
  charters: number;
  hours: number;
  earningsCents: number;
  /** This boat's share of the fleet's earnings (0–100), or of charters when nothing is recorded. */
  sharePercent: number;
  nextCharter: OwnerCharter | null;
}

/** One month of the Earnings statement: its charters, newest first, and their owner pay. */
export interface StatementMonth {
  /** "yyyy-MM" in the boat's zone. */
  key: string;
  /** "October 2026". */
  label: string;
  totalCents: number;
  rows: OwnerCharter[];
}

export interface OwnerAnalytics {
  kpis: OwnerKpis;
  monthly: MonthlyPoint[];
  byBoat: BoatPerformance[];
  upcoming: OwnerCharter[];
}

/**
 * One of the owner's boats on a trip, for the owner portal
 * (listOwnerTripBoats): date, time, boat, the guest's name, guest count and
 * occasion. The guest's contact and price are on the charter page (A2).
 */
export interface OwnerTripRow {
  tripBoatId: string;
  tripRef: string;
  stage: TripStage;
  boatId: string;
  boatName: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  guestName: string;
  guestCount: number;
  occasion: string | null;
  /** Null for a MANAGER, who sees no owner pay. */
  ownerPayCents: number | null;
  payout: PayoutPosition | null;
  /** The owner's answer columns (0091). Null on rows that don't read them. */
  answer?: {
    askedAt: Date | null;
    dueAt: Date | null;
    confirmedAt: Date | null;
    declinedAt: Date | null;
    via: OwnerCharterAnswer["via"];
    declineReason: string | null;
  };
}
