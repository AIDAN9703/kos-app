import type { Policy } from "@/shared/domain/policy";
import { OPEN_STAGES, type TripStage } from "@/shared/domain/values";
import type { PayoutHold } from "@/shared/money/owner";
import type { TripMoney } from "@/shared/money/trip-money";
import type { ConfirmationGap } from "./confirmation";

export type AttentionFlag =
  | "PAID_NOT_RESERVED"
  | "REFUND_DUE"
  | "BALANCE_OVERDUE"
  | "NOT_CONFIRMED_SOON"
  | "HOLD_EXPIRING"
  | "OWNER_PAY_MISSING"
  | "OWNER_PAY_DECISION"
  | "REFUND_NEEDS_REVIEW"
  | "DISPUTE_OPEN"
  | "IMPORT_CLASH"
  | "PAYMENT_ON_CLOSED_TRIP";

/** A quote's hold is "expiring" in its last 12 hours. */
const HOLD_EXPIRING_HOURS = 12;
const HOUR_MS = 3_600_000;

const DECISION_HOLDS: readonly PayoutHold[] = [
  "CANCELLED_AWAITING_DECISION",
  "DROPPED_AWAITING_DECISION",
  "REFUNDED_BEFORE_TRIP",
];
/** Stages where a non-house boat must have owner pay: it's quoted, or the owner will be paid. */
const OWNER_PAY_STAGES: readonly TripStage[] = ["QUOTED", "RESERVED", "CONFIRMED", "COMPLETED"];

/**
 * What needs a person on this trip (Needs attention, the board), in the
 * order of AttentionFlag:
 * - PAID_NOT_RESERVED: Requested or Quoted, with at least the deposit paid.
 *   The deposit, not what's needed to reserve today: that becomes the whole
 *   total on the due date, and a trip paid but not reserved stays so after it.
 * - REFUND_DUE, BALANCE_OVERDUE: from the money
 * - NOT_CONFIRMED_SOON: not Confirmed within notConfirmedAlertHours of the start (rule 6.3)
 * - HOLD_EXPIRING: a Quoted trip's hold ends within 12 hours
 * - OWNER_PAY_MISSING: a quoted or booked trip has a boat without owner pay
 * - OWNER_PAY_DECISION: a boat's pay waits on a decision (cancelled, dropped, refunded)
 * - REFUND_NEEDS_REVIEW: a Dashboard refund to classify
 * - DISPUTE_OPEN, IMPORT_CLASH (open trips)
 * - PAYMENT_ON_CLOSED_TRIP: money landed on a Lost trip and hasn't gone back.
 *   A Lost trip had nothing received when it closed, so any money paid on it
 *   came later. A late payment on a Cancelled trip isn't visible here: it is
 *   raised by the payment.on_closed_trip event and a team alert (4.2).
 */
export function attentionFlags(i: {
  stage: TripStage;
  money: TripMoney;
  gaps: ConfirmationGap[];
  firstStartAt: Date | null;
  holdExpiresAt: Date | null;
  ownerPayMissing: boolean;
  payoutHolds: (PayoutHold | null)[];
  refundsNeedingReview: number;
  importClash: boolean;
  now: Date;
  policy: Policy;
}): AttentionFlag[] {
  const { stage, money } = i;
  const now = i.now.getTime();
  const flags: AttentionFlag[] = [];
  const notBookedYet = stage === "REQUESTED" || stage === "QUOTED";

  if (
    notBookedYet &&
    money.totalCents > 0 &&
    money.paidCents > 0 &&
    money.paidCents >= money.depositCents
  ) {
    flags.push("PAID_NOT_RESERVED");
  }
  if (money.refundDueCents > 0) flags.push("REFUND_DUE");
  if (money.overdue) flags.push("BALANCE_OVERDUE");
  const unconfirmed = stage === "RESERVED" || (stage === "CONFIRMED" && i.gaps.length > 0);
  if (
    unconfirmed &&
    i.firstStartAt !== null &&
    i.firstStartAt.getTime() - now <= i.policy.notConfirmedAlertHours * HOUR_MS
  ) {
    flags.push("NOT_CONFIRMED_SOON");
  }
  if (
    stage === "QUOTED" &&
    i.holdExpiresAt !== null &&
    i.holdExpiresAt.getTime() > now &&
    i.holdExpiresAt.getTime() - now <= HOLD_EXPIRING_HOURS * HOUR_MS
  ) {
    flags.push("HOLD_EXPIRING");
  }
  if (i.ownerPayMissing && OWNER_PAY_STAGES.includes(stage)) flags.push("OWNER_PAY_MISSING");
  if (i.payoutHolds.some((h) => h !== null && DECISION_HOLDS.includes(h))) {
    flags.push("OWNER_PAY_DECISION");
  }
  if (i.refundsNeedingReview > 0) flags.push("REFUND_NEEDS_REVIEW");
  if (money.disputed) flags.push("DISPUTE_OPEN");
  if (i.importClash && OPEN_STAGES.includes(stage)) flags.push("IMPORT_CLASH");
  if (stage === "LOST" && money.paidCents > 0) flags.push("PAYMENT_ON_CLOSED_TRIP");
  return flags;
}
