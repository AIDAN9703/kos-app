import type { LocalDate } from "@/shared/domain/local-time";
import type { PayoutMethod } from "@/shared/domain/values";

/**
 * Money's view models (PORTALS 9.9), client-safe. Wave 1 has two tabs, To
 * collect and To pay; Commissions and Report come in wave 5.
 */

export const MONEY_TABS = ["collect", "pay"] as const;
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
  /** What's left to send: owner pay less what's paid, held or on its way. */
  amountCents: number;
}

/** Direct deposit: the daily run pays it, nobody has to. */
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
  why: "CANCELLED" | "DROPPED" | "REFUNDED";
  /** The suggested owner pay (rule 9.3), when there is one. */
  suggestedCents: number | null;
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

export type PayRow = ZelleRow | AutoRow | DecisionRow | ProblemRow;

export type PayGroupKey = "ZELLE" | "AUTO" | "DECISION" | "PROBLEMS";

export interface PayGroup {
  key: PayGroupKey;
  rows: PayRow[];
  totalCents: number;
}

export interface ToPay {
  /** Only the groups with rows, in the screen's order. */
  groups: PayGroup[];
  /** What's due to send by Zelle: the tab's total. */
  zelleCents: number;
  zelleCount: number;
}
