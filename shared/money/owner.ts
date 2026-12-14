import type { TripStage } from "@/shared/domain/values";
import { assertCents, mulRatio, splitProportionally, sumCents } from "./cents";
import type { Cents, PayoutFact } from "./types";

/**
 * Where one trip boat's owner pay stands.
 * - owed: the owner pay (0 when not set)
 * - paid: in the owner's bank, to whoever owned the boat then (a trip boat is paid once)
 * - held, pending: in the current owner's Stripe balance, or on its way there
 * - unpaid = owed − paid; uncovered = owed − paid − held − pending
 * unpaid and uncovered go below 0 when more went out than is now owed: held
 * money above the new amount is reversed.
 */
export interface PayoutPosition {
  owedCents: Cents;
  paidCents: Cents;
  heldCents: Cents;
  pendingCents: Cents;
  unpaidCents: Cents;
  uncoveredCents: Cents;
}

/** A payout row's amount less what came back (a void row is negative, so a voided payout nets to 0). */
const net = (r: Pick<PayoutFact, "amountCents" | "reversedCents">): Cents =>
  r.amountCents - r.reversedCents;

/**
 * Paid = Σ net of PAID rows for any owner. Held and pending count the current
 * owner's rows only: a previous owner's held share is reclaimed, so the
 * current owner is paid instead. FAILED and REVERSED rows count for nothing.
 */
export function payoutPosition(i: {
  ownerPayCents: Cents | null;
  currentOwnerAccountId: string;
  rows: readonly PayoutFact[];
}): PayoutPosition {
  const owed = assertCents(i.ownerPayCents ?? 0, "ownerPayCents");
  const paid = sumCents(i.rows.filter((r) => r.status === "PAID").map(net));
  const current = i.rows.filter((r) => r.ownerAccountId === i.currentOwnerAccountId);
  const held = sumCents(current.filter((r) => r.status === "HELD").map(net));
  const pending = sumCents(current.filter((r) => r.status === "PENDING").map(net));
  return {
    owedCents: owed,
    paidCents: paid,
    heldCents: held,
    pendingCents: pending,
    unpaidCents: owed - paid,
    uncoveredCents: owed - paid - held - pending,
  };
}

/**
 * What has left KOS's Stripe balance for owners: Σ net of PAID and HELD rows,
 * any owner. Held money sits in the owner's Stripe balance, so unlike
 * payoutPosition's paid it counts here; PENDING hasn't moved yet.
 */
export function sentToOwnersCents(
  rows: readonly Pick<PayoutFact, "status" | "amountCents" | "reversedCents">[]
): Cents {
  return sumCents(rows.filter((r) => r.status === "PAID" || r.status === "HELD").map(net));
}

/**
 * The owners' shares to set aside from one guest payment (rule 11.2). Each
 * eligible boat is due round(owner pay × min(1, paid ÷ total)) less what's
 * already covered for it, where paid includes this payment. When the boats
 * are due more than the payment, the payment is split between them in
 * proportion (largest remainder), so the transfers never exceed the charge.
 * Boats due nothing are left out.
 */
export function ownerSharesForPayment(i: {
  paymentCents: Cents;
  tripTotalCents: Cents;
  tripPaidCents: Cents;
  boats: readonly { tripBoatId: string; ownerPayCents: Cents; coveredCents: Cents }[];
}): { tripBoatId: string; cents: Cents }[] {
  const payment = assertCents(i.paymentCents, "paymentCents");
  const total = assertCents(i.tripTotalCents, "tripTotalCents");
  const paid = assertCents(i.tripPaidCents, "tripPaidCents");
  if (payment <= 0) return [];
  const earned = (ownerPay: Cents): Cents => {
    if (paid <= 0) return 0;
    if (paid >= total) return ownerPay;
    return mulRatio(ownerPay, paid, total);
  };
  const due = i.boats
    .map((b) => ({
      tripBoatId: b.tripBoatId,
      cents: Math.max(0, earned(assertCents(b.ownerPayCents)) - assertCents(b.coveredCents)),
    }))
    .filter((d) => d.cents > 0);
  if (sumCents(due.map((d) => d.cents)) <= payment) return due;
  const split = splitProportionally(
    payment,
    due.map((d) => d.cents)
  );
  return due
    .map((d, k) => ({ tripBoatId: d.tripBoatId, cents: split[k] }))
    .filter((d) => d.cents > 0);
}

/** Why an owner's waiting pay can't go out yet. */
export type PayoutHold =
  | "DISPUTE_OPEN"
  | "CANCELLED_AWAITING_DECISION"
  | "DROPPED_AWAITING_DECISION"
  | "REFUNDED_BEFORE_TRIP"
  | "NOT_BOOKED";

export interface PayoutHoldFacts {
  stage: TripStage;
  tripClosedAt: Date | null;
  boatRemovedAt: Date | null;
  /** trip_boat.owner_pay_set_at: the last decision on owner pay. */
  ownerPaySetAt: Date | null;
  boatEndsAt: Date;
  tripPaidCents: Cents;
  lastRefundAt: Date | null;
  hasOpenDispute: boolean;
}

const NOT_BOOKED: readonly TripStage[] = ["REQUESTED", "QUOTED", "LOST"];

/**
 * Staff haven't decided on owner pay since the event: it was never set, or
 * set before it. Saving it again, even at the same amount, is a decision.
 * An event with no time is treated as undecided.
 */
function undecidedSince(setAt: Date | null, event: Date | null): boolean {
  return event === null || setAt === null || setAt.getTime() < event.getTime();
}

/** The first hold that applies, in this order (ARCHITECTURE section 3), or null. */
export function payoutHold(f: PayoutHoldFacts): PayoutHold | null {
  if (f.hasOpenDispute) return "DISPUTE_OPEN";
  if (f.stage === "CANCELLED" && undecidedSince(f.ownerPaySetAt, f.tripClosedAt)) {
    return "CANCELLED_AWAITING_DECISION";
  }
  if (f.boatRemovedAt !== null && undecidedSince(f.ownerPaySetAt, f.boatRemovedAt)) {
    return "DROPPED_AWAITING_DECISION";
  }
  if (
    f.tripPaidCents <= 0 &&
    f.lastRefundAt !== null &&
    f.lastRefundAt.getTime() < f.boatEndsAt.getTime() &&
    undecidedSince(f.ownerPaySetAt, f.lastRefundAt)
  ) {
    return "REFUNDED_BEFORE_TRIP";
  }
  if (NOT_BOOKED.includes(f.stage)) return "NOT_BOOKED";
  return null;
}

/**
 * The owner can be paid once the boat's trip has ended (staff record Zelle
 * from then). The daily direct-deposit run also waits for the payout date:
 * payoutDue in features/owner-payouts/domain (rule 11.2, PORTALS 8.6).
 */
export function payoutReleasable(i: { boatEndsAt: Date; now: Date }): boolean {
  return i.now.getTime() >= i.boatEndsAt.getTime();
}
