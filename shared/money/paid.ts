import type { PaymentStatus } from "@/shared/domain/values";
import { sumCents } from "./cents";
import type { Cents, DisputeFact, PaymentFact, RefundFact, TripMoneyFacts } from "./types";

/**
 * What came in: SUCCEEDED payments, less SUCCEEDED corrections. A payment
 * entered by mistake and corrected was never received.
 */
export function receivedCents(f: Pick<TripMoneyFacts, "payments" | "refunds">): Cents {
  const succeeded = sumCents(
    f.payments.filter((p) => p.state === "SUCCEEDED").map((p) => p.amountCents)
  );
  const corrected = sumCents(
    f.refunds
      .filter((r) => r.kind === "CORRECTION" && r.status === "SUCCEEDED")
      .map((r) => r.amountCents)
  );
  return succeeded - corrected;
}

/** Bank debits still clearing. Not paid yet. */
export function clearingCents(p: readonly PaymentFact[]): Cents {
  return sumCents(p.filter((x) => x.state === "PROCESSING").map((x) => x.amountCents));
}

/** Money given back: SUCCEEDED refunds of kind REFUND. Pending ones don't count yet; corrections never do. */
export function refundedCents(r: readonly RefundFact[]): Cents {
  return sumCents(
    r.filter((x) => x.kind === "REFUND" && x.status === "SUCCEEDED").map((x) => x.amountCents)
  );
}

/** Chargebacks KOS lost. An open dispute still counts as paid. */
export function lostDisputeCents(d: readonly DisputeFact[]): Cents {
  return sumCents(d.filter((x) => x.status === "LOST").map((x) => x.amountCents));
}

/** Paid = received − refunded − lost disputes (rule 8.5). */
export function paidCents(f: Pick<TripMoneyFacts, "payments" | "refunds" | "disputes">): Cents {
  return receivedCents(f) - refundedCents(f.refunds) - lostDisputeCents(f.disputes);
}

/**
 * What can still be refunded from one payment: its amount less its live
 * refunds and corrections (PENDING or SUCCEEDED). Only a SUCCEEDED payment
 * can be refunded.
 */
export function refundableCents(
  paymentId: string,
  f: Pick<TripMoneyFacts, "payments" | "refunds">
): Cents {
  const payment = f.payments.find((p) => p.id === paymentId);
  if (!payment || payment.state !== "SUCCEEDED") return 0;
  const live = sumCents(
    f.refunds
      .filter(
        (r) => r.paymentId === paymentId && (r.status === "PENDING" || r.status === "SUCCEEDED")
      )
      .map((r) => r.amountCents)
  );
  return Math.max(0, payment.amountCents - live);
}

export function hasOpenDispute(d: readonly DisputeFact[]): boolean {
  return d.some((x) => x.status === "OPEN");
}

/** The payment track, checked in this order (ARCHITECTURE section 3). Derived, never stored. */
export function paymentStatus(i: {
  totalCents: Cents;
  paidCents: Cents;
  receivedCents: Cents;
  refundedCents: Cents;
  depositCents: Cents;
}): PaymentStatus {
  if (i.receivedCents <= 0) return "UNPAID";
  if (i.paidCents <= 0) return "REFUNDED";
  if (i.paidCents > i.totalCents) return "OVERPAID";
  if (i.refundedCents > 0) return "PARTLY_REFUNDED";
  if (i.paidCents === i.totalCents) return "PAID";
  if (i.paidCents >= i.depositCents) return "DEPOSIT_PAID";
  return "PARTLY_PAID";
}
