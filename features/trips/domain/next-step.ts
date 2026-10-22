import type { TripStage } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import type { PayoutHold } from "@/shared/money/owner";
import type { TripMoney } from "@/shared/money/trip-money";
import type { ConfirmationGap } from "./confirmation";

export type NextStepCode =
  | "PRICE"
  | "SEND_QUOTE"
  | "WAIT_FOR_PAYMENT"
  | "EXTEND_HOLD"
  | "RESOLVE_SLOT"
  | "CONFIRM_BOATS"
  | "COLLECT_BALANCE"
  | "DECIDE_OWNER_PAY"
  | "REFUND_DUE"
  | "NONE";

/** The one thing to do next on a trip, for the status line on the trip page. */
export interface NextStep {
  code: NextStepCode;
  label: string;
  tone: "action" | "waiting" | "done" | "problem";
  dueAt: Date | null;
}

/** The holds that wait on a staff decision about owner pay (rules 9.3, 7.5). */
const DECISION_HOLDS: readonly PayoutHold[] = [
  "CANCELLED_AWAITING_DECISION",
  "DROPPED_AWAITING_DECISION",
  "REFUNDED_BEFORE_TRIP",
];

const DONE_LABELS: Record<TripStage, string> = {
  REQUESTED: "Nothing to do",
  QUOTED: "Nothing to do",
  RESERVED: "Nothing to do",
  CONFIRMED: "All set: confirmed and paid",
  COMPLETED: "Completed",
  LOST: "Lost",
  CANCELLED: "Cancelled",
};

function step(
  code: NextStepCode,
  label: string,
  tone: NextStep["tone"],
  dueAt: Date | null = null
): NextStep {
  return { code, label, tone, dueAt };
}

function confirmLabel(gaps: readonly ConfirmationGap[]): string {
  const owner = gaps.some((g) => g.missing.includes("OWNER_OK"));
  const captain = gaps.some((g) => g.missing.includes("CAPTAIN"));
  if (owner && captain) return "Get the owner's OK and assign a captain";
  if (owner) return "Get the owner's OK";
  if (captain) return "Assign a captain";
  return "Confirm the trip";
}

/**
 * The next step, first match wins:
 * 1. money problems: a refund due, paid but the dates were taken, an overdue
 *    balance, money on a Lost trip (as PAYMENT_ON_CLOSED_TRIP in attentionFlags)
 * 2. the stage's own step: price and send a Requested trip; a Quoted trip
 *    waits for payment while its hold lasts; a Reserved trip, or a Confirmed
 *    one with a gap, needs its boats confirmed
 * 3. owner pay: a decision a hold waits on, or owner pay missing on a booked trip
 * 4. a balance still to collect
 * 5. nothing to do
 */
export function nextStep(i: {
  stage: TripStage;
  money: TripMoney;
  gaps: ConfirmationGap[];
  holdExpiresAt: Date | null;
  paidButNotReserved: boolean;
  payoutHold: PayoutHold | null;
  ownerPayMissing: boolean;
  now: Date;
}): NextStep {
  const { stage, money } = i;
  if (money.refundDueCents > 0) {
    return step(
      "REFUND_DUE",
      `Refund ${formatCents(money.refundDueCents)}: the guest paid more than the total`,
      "problem"
    );
  }
  if (i.paidButNotReserved) {
    return step(
      "RESOLVE_SLOT",
      "Paid, but the dates were taken: move the trip or refund it",
      "problem"
    );
  }
  if (money.overdue) {
    return step(
      "COLLECT_BALANCE",
      `Collect the overdue balance of ${formatCents(money.balanceCents)}`,
      "problem"
    );
  }
  if (stage === "LOST" && money.paidCents > 0) {
    return step(
      "REFUND_DUE",
      `${formatCents(money.paidCents)} landed on a Lost trip: refund it or reopen the trip`,
      "problem"
    );
  }

  if (stage === "REQUESTED" || stage === "QUOTED") {
    if (money.totalCents <= 0) return step("PRICE", "Price the trip", "action");
    if (i.ownerPayMissing) return step("PRICE", "Set the owner pay", "action");
  }
  if (stage === "REQUESTED") return step("SEND_QUOTE", "Send the quote", "action");
  if (stage === "QUOTED") {
    if (money.clearingCents > 0) {
      return step("WAIT_FOR_PAYMENT", "Waiting for a bank payment to clear", "waiting");
    }
    if (i.holdExpiresAt === null || i.holdExpiresAt.getTime() <= i.now.getTime()) {
      return step(
        "EXTEND_HOLD",
        "The hold on the dates ran out: extend it or send the quote again",
        "action",
        i.holdExpiresAt
      );
    }
    return step("WAIT_FOR_PAYMENT", "Waiting for the guest to pay", "waiting", i.holdExpiresAt);
  }
  if (stage === "RESERVED" || (stage === "CONFIRMED" && i.gaps.length > 0)) {
    return step("CONFIRM_BOATS", confirmLabel(i.gaps), "action");
  }

  if (i.payoutHold !== null && DECISION_HOLDS.includes(i.payoutHold)) {
    return step("DECIDE_OWNER_PAY", "Decide the owner's pay", "action");
  }
  if (i.ownerPayMissing && (stage === "CONFIRMED" || stage === "COMPLETED")) {
    return step("DECIDE_OWNER_PAY", "Set the owner pay", "action");
  }
  if (money.balanceCents > 0) {
    return step(
      "COLLECT_BALANCE",
      `Waiting for the balance of ${formatCents(money.balanceCents)}`,
      "waiting"
    );
  }
  return step("NONE", DONE_LABELS[stage], "done");
}
