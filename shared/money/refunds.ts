import { assertCents, mulRatio } from "./cents";
import type { Cents } from "./types";

/**
 * How much of a refund should lower the trip's price (the REFUND_CREDIT line
 * staff start from): the refund less whatever was overpaid before it. Giving
 * back money paid twice lowers nothing (rule 9.1). Always 0 … the refund.
 */
export function suggestRefundCreditCents(i: {
  refundCents: Cents;
  paidBeforeCents: Cents;
  totalBeforeCents: Cents;
}): Cents {
  const refund = assertCents(i.refundCents, "refundCents");
  const overpaid = Math.max(0, assertCents(i.paidBeforeCents) - assertCents(i.totalBeforeCents));
  return Math.min(refund, Math.max(0, refund - overpaid));
}

/**
 * The owner's suggested pay once a trip is cancelled or their boat dropped
 * (rules 9.3, 7.5): the same share of what KOS kept as they had of the full
 * price. round(owner pay × kept ÷ total before credits), and never more than
 * the owner pay. Staff confirm or change it.
 */
export function cancellationOwnerShareCents(i: {
  ownerPayCents: Cents;
  totalBeforeCreditsCents: Cents;
  keptCents: Cents;
}): Cents {
  const ownerPay = assertCents(i.ownerPayCents, "ownerPayCents");
  const total = assertCents(i.totalBeforeCreditsCents, "totalBeforeCreditsCents");
  const kept = assertCents(i.keptCents, "keptCents");
  if (ownerPay <= 0 || total <= 0 || kept <= 0) return 0;
  return mulRatio(ownerPay, Math.min(kept, total), total);
}
