import type { Policy } from "@/shared/domain/policy";
import { OPEN_STAGES, type TripStage } from "@/shared/domain/values";
import type { PayoutHold } from "@/shared/money/owner";
import type { TripMoney } from "@/shared/money/trip-money";
import type { Cents } from "@/shared/money/types";
import type { ConfirmationGap } from "./confirmation";

/** Every attention flag, in the order the labels list them. */
export const ATTENTION_FLAGS = [
  "PAID_NOT_RESERVED",
  "REFUND_DUE",
  "BALANCE_OVERDUE",
  "NOT_CONFIRMED_SOON",
  "HOLD_EXPIRING",
  "OWNER_PAY_MISSING",
  "OWNER_PAY_DECISION",
  "REFUND_NEEDS_REVIEW",
  "DISPUTE_OPEN",
  "IMPORT_CLASH",
  "PAYMENT_ON_CLOSED_TRIP",
] as const;

export type AttentionFlag = (typeof ATTENTION_FLAGS)[number];

/** Owner-pay flags: only for viewers who see the company's economics (trip:view-economics, section 9). */
const ECONOMICS_FLAGS: readonly AttentionFlag[] = ["OWNER_PAY_MISSING", "OWNER_PAY_DECISION"];

/** The attention flags a viewer may see on rows and filter by. */
export function attentionFlagsFor(canSeeEconomics: boolean): AttentionFlag[] {
  return canSeeEconomics
    ? [...ATTENTION_FLAGS]
    : ATTENTION_FLAGS.filter((f) => !ECONOMICS_FLAGS.includes(f));
}

/**
 * A trip's flags as this viewer may see them (attentionFlagsFor): without
 * trip:view-economics, no owner-pay flag. Every page that sends a trip's
 * flags to the browser (the trip page, the person page) puts them through it.
 */
export function flagsForViewer(
  flags: readonly AttentionFlag[],
  canSeeEconomics: boolean
): AttentionFlag[] {
  const allowed = attentionFlagsFor(canSeeEconomics);
  return flags.filter((f) => allowed.includes(f));
}

/** A quote's hold is "expiring" in its last 12 hours. */
const HOLD_EXPIRING_HOURS = 12;
const HOUR_MS = 3_600_000;

/** A payment received after the trip closed that hasn't all gone back. */
function paidAfterClosing(
  closedAt: Date | null,
  payments: readonly { receivedAt: Date | null; refundableCents: Cents }[]
): boolean {
  if (closedAt === null) return false;
  return payments.some(
    (p) =>
      p.receivedAt !== null && p.receivedAt.getTime() > closedAt.getTime() && p.refundableCents > 0
  );
}

/** The payout holds only a staff decision on owner pay lifts (rules 9.3, 7.5). */
export const DECISION_HOLDS: readonly PayoutHold[] = [
  "CANCELLED_AWAITING_DECISION",
  "DROPPED_AWAITING_DECISION",
  "REFUNDED_BEFORE_TRIP",
];
/** Stages where a non-house boat must have owner pay: it's quoted, or the owner will be paid. */
const OWNER_PAY_STAGES: readonly TripStage[] = ["QUOTED", "RESERVED", "CONFIRMED", "COMPLETED"];

/**
 * What needs a person on this trip (the board, Needs you), in the
 * order of AttentionFlag:
 * - PAID_NOT_RESERVED: Requested or Quoted, with at least the deposit paid.
 *   The deposit, not what's needed to reserve today: that becomes the whole
 *   total on the due date, and a trip paid but not reserved stays so after it.
 * - REFUND_DUE, BALANCE_OVERDUE: from the money
 * - NOT_CONFIRMED_SOON: not Confirmed within notConfirmedAlertHours of the start (rule 6.3),
 *   until it starts: a trip that sailed can't be confirmed any more (it
 *   becomes Completed once it ends, rule 6.5), so it stops asking
 * - HOLD_EXPIRING: a Quoted trip's hold ends within 12 hours
 * - OWNER_PAY_MISSING: a quoted or booked trip has a boat without owner pay
 * - OWNER_PAY_DECISION: a boat's pay waits on a decision (cancelled, dropped, refunded)
 * - REFUND_NEEDS_REVIEW: a Dashboard refund to classify
 * - DISPUTE_OPEN, IMPORT_CLASH (open trips)
 * - PAYMENT_ON_CLOSED_TRIP: money landed on a closed trip and hasn't gone back.
 *   A Lost trip had nothing received when it closed, so any money paid on it
 *   came later: the flag stays while anything is paid. A Cancelled trip keeps
 *   what it was paid before it closed, so only a payment received after
 *   `closedAt` counts, while some of it is still refundable. That needs the
 *   optional `closedAt` and `payments` (the trip's SUCCEEDED payments); without
 *   them a late payment on a Cancelled trip is raised only by the
 *   payment.on_closed_trip event and a team alert (4.2).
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
  /** When the trip was closed (Lost or Cancelled): trip.closed_at. */
  closedAt?: Date | null;
  /** The trip's SUCCEEDED payments: when each landed and how much of it can still be refunded. */
  payments?: readonly { receivedAt: Date | null; refundableCents: Cents }[];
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
    i.firstStartAt.getTime() > now &&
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
  if (
    (stage === "LOST" && money.paidCents > 0) ||
    (stage === "CANCELLED" && paidAfterClosing(i.closedAt ?? null, i.payments ?? []))
  ) {
    flags.push("PAYMENT_ON_CLOSED_TRIP");
  }
  return flags;
}
