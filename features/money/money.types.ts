import type { LocalDate, LocalMonth } from "@/shared/domain/local-time";
import type { PeriodPick } from "@/shared/domain/period";
import type {
  BookingSource,
  CompanyCategory,
  CompanyEntryKind,
  PayoutMethod,
  RegionId,
  TripCostKind,
} from "@/shared/domain/values";
import type { CashFigures, CompanyFigures } from "@/shared/money";
import type { SailTotals } from "./queries/finance.reads";

/**
 * Money's view models (PORTALS 9.9), client-safe: To collect, To pay,
 * Commissions (the commissions feature's own tab) and Financials.
 */

export const MONEY_TABS = ["collect", "pay", "commissions", "financials"] as const;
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
  /** A bank payment that covers the balance is on its way: nothing to chase. */
  clearing: boolean;
  /** What a bank payment still clearing covers. With any, the guest can pay nothing online: no link to send or copy. */
  clearingCents: number;
  /** How Send the balance link can reach the guest; null when it can't (no email, no texts). */
  send: { email: boolean; sms: boolean } | null;
}

export type CollectGroupKey = "OVERDUE" | "THIS_WEEK" | "LATER" | "CLEARING";

export interface CollectGroup {
  key: CollectGroupKey;
  rows: CollectRow[];
  totalCents: number;
}

export interface ToCollect {
  /** Only the groups with rows, most urgent first. */
  groups: CollectGroup[];
  /** What is still to collect: the bank-payments-clearing group is in neither figure. */
  totalCents: number;
  trips: number;
}

/** To collect for the screen, with how many trips' figures are being worked out again (not in it yet). */
export interface ToCollectVM extends ToCollect {
  behind: number;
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

// ── Financials ──────────────────────────────────────────────────────────────

/** One column of the statement: its trips' sums, with their trip costs by kind. */
export interface StatementColumn extends SailTotals {
  tripCostByKind: Record<TripCostKind, number>;
}

/** A trip in the month's list. */
export interface StatementTripVM {
  tripId: string;
  tripRef: string;
  guestName: string;
  sailsOn: LocalDate | null;
  /** Boats still on the trip first. */
  boats: string;
  fleet: boolean;
  cancelled: boolean;
  kosKeepsCents: number;
  kosNetCents: number;
}

/** A month of the year, or a year of all time. */
export interface BreakdownRowVM {
  period: PeriodPick;
  trips: number;
  guestPaysCents: number;
  /** Guest pays less KOS net (expensesCents in domain/financials), as the dashboard's. */
  expensesCents: number;
  kosKeepsCents: number;
  kosNetCents: number;
}

/** A source's part of the period's bookings. */
export interface SourceShare {
  source: BookingSource;
  count: number;
  grossCents: number;
  /** count / total, 0 to 1. */
  share: number;
  /** grossCents / totalGrossCents, 0 to 1 (0 when nothing has a gross yet). */
  grossShare: number;
}

/** Bookings by source (sourceShares): Financials' and the dashboard's. */
export interface SourceShares {
  total: number;
  totalGrossCents: number;
  /** The sources with bookings, most first (then the most gross, then the list's order). */
  rows: SourceShare[];
}

/** Other income or overhead as the entries panel lists it: once on a day, or every month. */
export type CompanyEntryVM = {
  id: string;
  kind: CompanyEntryKind;
  category: CompanyCategory;
  label: string;
  cents: number;
  /** Who entered it; null once their login is gone. */
  addedBy: string | null;
} & (
  | { every: "once"; on: LocalDate }
  /** Counts from its first month up to (not including) `until`. */
  | { every: "month"; from: LocalMonth; until: LocalMonth | null }
);

/**
 * Money > Financials for a period: the trips sailing in it as one statement,
 * the company's take, money in, bookings, commissions, and what's held right
 * now. Cents stay whole numbers; the view formats them.
 */
export interface FinancialsVM {
  period: PeriodPick;
  regionId: RegionId | null;
  /** Only with more than one to pick from: the active ones, an off one with trips in the period, and the one picked. */
  regions: { id: RegionId; name: string }[];
  /** Trips whose figures are being worked out again (figuresBehind): in no total yet, or as they were. */
  behind: number;
  /** Owners' boats and the KOS fleet only when the period has both. */
  statement: {
    all: StatementColumn;
    owners: StatementColumn | null;
    fleet: StatementColumn | null;
  };
  /** Null without company:view, or with a region picked. Entries only for a month. */
  company: (CompanyFigures & { canManage: boolean; entries: CompanyEntryVM[] | null }) | null;
  breakdown:
    | { grain: "trip"; trips: StatementTripVM[] }
    | { grain: "month" | "year"; rows: BreakdownRowVM[] };
  cash: CashFigures;
  /** Booked in the period, by source, most first. */
  sources: SourceShares;
  brokers: BrokerRowVM[];
  /** Null for all time. */
  boats: { boatId: string; name: string; trips: number; kosKeepsCents: number }[] | null;
  /** Not the period's: as it stands now, every region's. Null with a region picked. */
  now: HeldNowVM | null;
}

/** A broker's commission: earned on the trips sailing in the period, and paid in it. */
export interface BrokerRowVM {
  brokerId: string;
  name: string;
  earnedCents: number;
  /** Some of what they earned is still an estimate. */
  estimated: boolean;
  paidCents: number;
}

/** Guest money as it stands now, every region's (Financials' Right now, the dashboard's cash). */
export interface HeldNowVM {
  guestsOweCents: number;
  /** Guest money KOS holds for trips still to sail. */
  heldCents: number;
  /** Of that, what already went to their owners. */
  sentToOwnersCents: number;
  /** Held, with the no-boat trips' money, less what went to owners: what should be on hand. */
  onHandCents: number;
  noBoatTrips: number;
  noBoatCents: number;
  /** Most owed now first. */
  owners: { ownerAccountId: string; name: string; owedNowCents: number; toSailCents: number }[];
}

/** KOS fleet's face, "Kept by KOS": this month's statement for fleet boats. */
export interface KeptByKos {
  month: LocalMonth;
  trips: number;
  kosKeepsCents: number;
}
