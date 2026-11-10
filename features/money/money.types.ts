import type { LocalDate } from "@/shared/domain/local-time";
import type { PayoutMethod, RegionId, TripStage } from "@/shared/domain/values";

/**
 * Money's view models (PORTALS 9.9), client-safe: To collect, To pay,
 * Commissions (the commissions feature's own tab) and Report.
 */

export const MONEY_TABS = ["collect", "pay", "commissions", "report"] as const;
export type MoneyTab = (typeof MONEY_TABS)[number];

// ── To collect ──────────────────────────────────────────────────────────────

/** A booked trip whose guest still owes money. */
export interface CollectRow {
  tripId: string;
  tripRef: string;
  guestName: string;
  balanceCents: number;
  /** When the balance is due (the trip's local date); null when the trip has no due date. */
  dueDate: LocalDate | null;
  overdue: boolean;
  /** Days past the due date when overdue, else days until it; null without a due date. */
  days: number | null;
  /** How Send the balance link can reach the guest; null when it can't (no email, no texts). */
  send: { email: boolean; sms: boolean } | null;
}

export type CollectGroupKey = "OVERDUE" | "THIS_WEEK" | "LATER";

export interface CollectGroup {
  key: CollectGroupKey;
  rows: CollectRow[];
  totalCents: number;
}

export interface ToCollect {
  /** Only the groups with rows, most urgent first. */
  groups: CollectGroup[];
  totalCents: number;
  trips: number;
}

// ── To pay ──────────────────────────────────────────────────────────────────

interface PayRowBase {
  /** Stable React key. */
  key: string;
  ownerAccountId: string;
  ownerName: string;
  tripId: string;
  tripRef: string;
  boatName: string;
  /** The trip's local day (its first start), "YYYY-MM-DD". */
  tripOn: LocalDate;
}

/** Trip over, owner paid by hand: someone sends it by Zelle, then marks it sent. */
export interface ZelleRow extends PayRowBase {
  kind: "ZELLE";
  tripBoatId: string;
  /** The trip's last local day. */
  endedOn: LocalDate;
  /** The local day after the trip (rule 11.2, payout-date.ts). */
  dueOn: LocalDate;
  /** Days past dueOn: 0 is due today, negative is not due yet. */
  daysLate: number;
  zelleContact: string | null;
  /** A super admin approved this Zelle (B39): Mark sent can record a Zelle to it. */
  approved: boolean;
  /** What's left to send: owner pay less what's paid, held or on its way. */
  amountCents: number;
}

/** Trip over, direct deposit: waiting for a super admin's Release (B37). */
export interface ReleaseRow extends PayRowBase {
  kind: "RELEASE";
  tripBoatId: string;
  /** The trip's last local day. */
  endedOn: LocalDate;
  amountCents: number;
  bankLast4: string | null;
  /** A super admin approved their bank (B39): Release can go to it. */
  approved: boolean;
}

/** Direct deposit a super admin released: the daily run pays it. */
export interface AutoRow extends PayRowBase {
  kind: "AUTO";
  amountCents: number;
  /** The run that releases it, as the trip's local date (never in the past). */
  releasesOn: LocalDate;
  bankLast4: string | null;
  /** A payout is already on its way to their bank. */
  sending: boolean;
}

/** Owner pay that waits on staff after a cancellation, a dropped boat or a refund. */
export interface DecisionRow extends PayRowBase {
  kind: "DECISION";
  tripBoatId: string;
  why: "CANCELLED" | "DROPPED" | "REFUNDED";
  /** The suggested owner pay (rule 9.3), when there is one. */
  suggestedCents: number | null;
}

/** A guest's refund paid back by hand (Zelle, cash, check) that nobody has marked sent. */
export interface RefundRow {
  key: string;
  kind: "REFUND";
  refundId: string;
  tripId: string;
  tripRef: string;
  guestName: string;
  /** How it goes back: "Zelle", "cash", "check". */
  method: string;
  amountCents: number;
  /** The day it was promised (the cancel or refund), local to the trip. */
  sinceOn: LocalDate;
  /** Days since then: 0 is today. */
  daysWaiting: number;
}

/** KOS's Stripe balance can't cover the next run's direct deposit top-ups. */
export interface StripeShortRow {
  key: string;
  kind: "STRIPE_SHORT";
  /** What the next run tops up from KOS's balance. */
  dueCents: number;
  availableCents: number;
  shortCents: number;
  /** The next run's day, in the team's zone. */
  runOn: LocalDate;
}

/** An owner payout that failed and wasn't sent again. */
export interface ProblemRow extends PayRowBase {
  kind: "FAILED";
  payoutId: string;
  method: PayoutMethod;
  amountCents: number;
  bankLast4: string | null;
  failureReason: string | null;
  /** When it was sent (local to the trip). */
  sentOn: LocalDate;
}

export type PayRow =
  | ZelleRow
  | RefundRow
  | ReleaseRow
  | AutoRow
  | DecisionRow
  | ProblemRow
  | StripeShortRow;

export type PayGroupKey = "ZELLE" | "RELEASE" | "AUTO" | "DECISION" | "PROBLEMS";

export interface PayGroup {
  key: PayGroupKey;
  rows: PayRow[];
  totalCents: number;
}

export interface ToPay {
  /** Only the groups with rows, in the screen's order. */
  groups: PayGroup[];
  /** What's due to send by hand, owner pay and guest refunds. */
  zelleCents: number;
  zelleCount: number;
  /** Direct deposit waiting for a super admin's Release. With zelleCents, the tab's total. */
  releaseCents: number;
}

/** To pay for the viewer: Mark sent and Release only on what's theirs to do (a super admin's). */
export interface ToPayVM extends ToPay {
  /** Owner pay: Release, Mark sent (payout:manage). */
  canPayOwners: boolean;
  /** Guests' refunds paid back by hand (payment:refund). */
  canRefund: boolean;
}

// ── Report ──────────────────────────────────────────────────────────────────

/** One column of the month's lines (PORTALS 9.9 Report), from tripEconomics. */
export interface ReportFigures {
  trips: number;
  /** What guests pay: the trip total, or what was kept on a cancelled trip. */
  guestPaysCents: number;
  /** Owner pay (KOS fleet pays none). */
  ownerShareCents: number;
  /** Captains, add-on vendors and trip costs. */
  costsCents: number;
  taxCents: number;
  kosKeepsCents: number;
  commissionCents: number;
  /** Some commission is still an estimate (not locked yet). */
  commissionEstimated: boolean;
  stripeFeesCents: number;
  kosNetCents: number;
}

/** One trip's line in the Report and the CSV. */
export interface ReportTripRow extends ReportFigures {
  tripId: string;
  tripRef: string;
  sailsOn: LocalDate;
  stage: TripStage;
  guestName: string;
  boats: string;
  /** Every boat on the trip is KOS's own. */
  fleet: boolean;
  regionId: RegionId | null;
  regionName: string | null;
}

export interface MoneyReport {
  /** "YYYY-MM" */
  month: string;
  total: ReportFigures;
  owners: ReportFigures;
  fleet: ReportFigures;
  /** By region, only when more than one region is active. */
  regions: { regionId: RegionId; name: string; figures: ReportFigures }[];
  trips: ReportTripRow[];
}
