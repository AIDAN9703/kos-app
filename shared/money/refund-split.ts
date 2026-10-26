import {
  STRIPE_PAYMENT_METHODS,
  type PaymentMethod,
  type RefundReason,
} from "@/shared/domain/values";
import { assertCents, sumCents } from "./cents";
import { refundableCents } from "./paid";
import { suggestRefundCreditCents } from "./refunds";
import type { Cents, TripMoneyFacts } from "./types";

/**
 * One refund amount, split across a trip's payments (PORTALS 6.1 j, the
 * Cancel and refund dialog), and how much of each part lowers the price.
 * Pure: the dialog previews it, and the use case runs the same rule under
 * the trip's lock.
 */

/** Reasons that never lower the price: money paid twice, or taken by mistake (rule 9.1). */
const KEEPS_THE_PRICE: readonly RefundReason[] = ["DUPLICATE", "MISTAKE"];

/**
 * How much of a refund lowers the trip's price, from why it's given (the
 * closed "Why" choice that replaced "Lowers the price by"): nothing for
 * money paid twice or taken by mistake; otherwise the refund less whatever
 * was overpaid before it (suggestRefundCreditCents). So a cancellation,
 * goodwill or price-change refund lowers the price, and the guest never
 * shows as owing it.
 */
export function refundCreditCents(
  reason: RefundReason,
  i: { refundCents: Cents; paidBeforeCents: Cents; totalBeforeCents: Cents }
): Cents {
  assertCents(i.refundCents, "refundCents");
  if (KEEPS_THE_PRICE.includes(reason)) return 0;
  return suggestRefundCreditCents(i);
}

export interface RefundablePayment {
  id: string;
  method: PaymentMethod | null;
  receivedAt: Date | null;
  /** What can still go back from it (refundableCents). */
  refundableCents: Cents;
  /**
   * It can't be refunded from the app: a card payment with no Stripe link
   * (refund it in the Stripe Dashboard), or one with a dispute open.
   */
  blocked: boolean;
}

export interface RefundPart {
  paymentId: string;
  amountCents: Cents;
  /** Back through Stripe; otherwise staff send it themselves (Zelle, cash, a check). */
  viaStripe: boolean;
  /** How much of this part lowers the price (refundCreditCents, part by part). */
  creditCents: Cents;
}

export interface RefundPlan {
  parts: RefundPart[];
  /** More than the payments can give back: this much has nowhere to go. */
  unplacedCents: Cents;
  /** Everything the payments can still give back (the dialog's "everything paid"). */
  refundableCents: Cents;
}

export function viaStripe(method: PaymentMethod | null): boolean {
  return method !== null && (STRIPE_PAYMENT_METHODS as readonly string[]).includes(method);
}

/**
 * The trip's payments that money can go back from: each SUCCEEDED one with
 * what it can still give back. A Stripe payment the app has no Stripe link
 * for (`stripeLinked` lists the ones it has) is refunded in the Stripe
 * Dashboard instead, and one with a dispute open waits for the dispute.
 */
export function refundablePayments(
  f: Pick<TripMoneyFacts, "payments" | "refunds" | "disputes">,
  stripeLinked: ReadonlySet<string>
): RefundablePayment[] {
  return f.payments
    .filter((p) => p.state === "SUCCEEDED")
    .map((p) => ({
      id: p.id,
      method: p.method,
      receivedAt: p.receivedAt,
      refundableCents: refundableCents(p.id, f),
      blocked:
        (viaStripe(p.method) && !stripeLinked.has(p.id)) ||
        f.disputes.some((d) => d.paymentId === p.id && d.status === "OPEN"),
    }));
}

/**
 * Splits one refund across the payments:
 * - Stripe payments first (card, bank debit, pay over time): they go back
 *   on their own, while the rest need someone to send money by hand.
 * - Within each group, the newest payment first: it's the most likely to
 *   still be refundable in Stripe, and the last money in is the first out.
 * - Each payment gives at most what it can still give back; blocked ones
 *   and ones with nothing left are skipped.
 * Then each part's credit, in that order, as if the parts before it had
 * already gone back: the paid and the total each come down by them.
 */
export function planRefund(i: {
  amountCents: Cents;
  reason: RefundReason;
  /** The trip's paid and total before this refund (paidCents, tripTotalCents). */
  paidCents: Cents;
  totalCents: Cents;
  payments: readonly RefundablePayment[];
}): RefundPlan {
  const amount = assertCents(i.amountCents, "amountCents");
  const usable = i.payments.filter((p) => !p.blocked && assertCents(p.refundableCents) > 0);
  const time = (p: RefundablePayment) => p.receivedAt?.getTime() ?? -Infinity;
  const ordered = [...usable].sort(
    (a, b) =>
      Number(viaStripe(b.method)) - Number(viaStripe(a.method)) ||
      time(b) - time(a) ||
      a.id.localeCompare(b.id)
  );

  const parts: RefundPart[] = [];
  let left = Math.max(0, amount);
  let paidBefore = assertCents(i.paidCents, "paidCents");
  let totalBefore = assertCents(i.totalCents, "totalCents");
  for (const p of ordered) {
    if (left <= 0) break;
    const take = Math.min(left, p.refundableCents);
    const credit = refundCreditCents(i.reason, {
      refundCents: take,
      paidBeforeCents: paidBefore,
      totalBeforeCents: totalBefore,
    });
    parts.push({ paymentId: p.id, amountCents: take, viaStripe: viaStripe(p.method), creditCents: credit });
    left -= take;
    paidBefore -= take;
    totalBefore -= credit;
  }
  return {
    parts,
    unplacedCents: left,
    refundableCents: sumCents(usable.map((p) => p.refundableCents)),
  };
}
