import type { OwnerPayoutLine, TemplateData } from "@/features/messaging/templates";
import { localDate } from "@/shared/domain/local-time";
import { BOOKED_STAGES, type TripStage } from "@/shared/domain/values";
import { sumCents, type Cents, type PayoutHold } from "@/shared/money";

/**
 * The monthly owner statement (rule 11.6), built from rows the job read. Pure.
 * Money is summed with shared/money. Each trip boat's owner pay, what's owed
 * on it now and what holds it come from owner-payouts' payoutLines, so the
 * statement agrees with the owner portal's Earnings.
 */

/**
 * Holds under which the owner pay itself is still for staff to decide: a
 * cancelled trip, a dropped boat, or a refund before the trip (rules 9.3,
 * 7.5). The trip boat still carries the amount from before, and staff may
 * lower it.
 */
const PAY_DECISION_HOLDS: readonly PayoutHold[] = [
  "CANCELLED_AWAITING_DECISION",
  "DROPPED_AWAITING_DECISION",
  "REFUNDED_BEFORE_TRIP",
];

/**
 * Staff haven't decided this trip boat's owner pay yet. The statement leaves
 * it out rather than mail an amount that may change: whatever is paid for it
 * later shows under Payouts in the month it's paid.
 */
export function awaitingPayDecision(hold: PayoutHold | null): boolean {
  return hold !== null && PAY_DECISION_HOLDS.includes(hold);
}

/**
 * A trip boat belongs on its owner's statement when it was booked and is
 * still on the trip, or when staff kept owner pay for it after a cancellation
 * or after dropping the boat (rules 9.3, 7.5).
 */
export function onStatement(b: {
  stage: TripStage;
  removedAt: Date | null;
  ownerPayCents: Cents | null;
}): boolean {
  if (b.removedAt === null && BOOKED_STAGES.includes(b.stage)) return true;
  const keptPay = (b.ownerPayCents ?? 0) > 0;
  return keptPay && (b.stage === "CANCELLED" || b.removedAt !== null);
}

export interface StatementTrip {
  tripRef: string;
  boatName: string;
  startsAt: Date;
  timezone: string;
  /** The trip boat's owner pay, 0 when not set (its payout position's owed). */
  ownerPayCents: Cents;
  /** What can go to the owner now and hasn't: owner-payouts' owedNowCents, as Earnings counts it. */
  owedNowCents: Cents;
}

export interface StatementPayout {
  tripRef: string;
  boatName: string;
  tripStartsAt: Date;
  timezone: string;
  /** Negative on a void row. */
  amountCents: Cents;
  reversedCents: Cents;
  paidAt: Date;
}

/**
 * The statement for one owner and month:
 * - trips: last month's trip boats and the owner pay for each
 * - payouts: what reached the owner that month (a void row shows negative)
 * - ownerPayCents: Σ owner pay of those trips
 * - paidCents: Σ those payouts
 * - owedCents: what's still to reach the owner for those trips and can go
 *   now (the trip is over and nothing holds it), as Earnings counts it
 * The job leaves out trip boats whose pay awaits a decision (awaitingPayDecision).
 */
export function buildStatement(i: {
  ownerName: string;
  month: string;
  trips: readonly StatementTrip[];
  payouts: readonly StatementPayout[];
}): TemplateData["owner.monthly_statement"] {
  const trips: OwnerPayoutLine[] = [...i.trips]
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .map((t) => ({
      tripRef: t.tripRef,
      boatName: t.boatName,
      tripDate: localDate(t.startsAt, t.timezone),
      amountCents: t.ownerPayCents,
    }));
  const payouts: OwnerPayoutLine[] = [...i.payouts]
    .sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime())
    .map((p) => ({
      tripRef: p.tripRef,
      boatName: p.boatName,
      tripDate: localDate(p.tripStartsAt, p.timezone),
      amountCents: p.amountCents - p.reversedCents,
    }));
  return {
    ownerName: i.ownerName,
    month: i.month,
    trips,
    ownerPayCents: sumCents(trips.map((t) => t.amountCents)),
    paidCents: sumCents(payouts.map((p) => p.amountCents)),
    owedCents: sumCents(i.trips.map((t) => t.owedNowCents)),
    payouts,
  };
}
