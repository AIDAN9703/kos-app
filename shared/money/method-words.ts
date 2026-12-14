import type { PaymentMethod, PayoutMethod } from "@/shared/domain/values";

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CARD: "Card",
  BANK_DEBIT: "Bank debit",
  BNPL: "Pay over time",
  ZELLE: "Zelle",
  CASH: "Cash",
  CHECK: "Check",
  WIRE: "Wire",
  MARKETPLACE: "Marketplace payout",
  OTHER: "Other",
};

/** Also labels payout history, where OUTSIDE_APP marks trips paid before the app tracked payouts. */
export const PAYOUT_METHOD_LABELS: Record<PayoutMethod, string> = {
  STRIPE: "Direct deposit",
  ZELLE: "Zelle",
  OUTSIDE_APP: "Paid outside the app",
};

/** A label inside a sentence: lower case, but Zelle keeps its capital. */
const inWords = (label: string) => (label === "Zelle" ? label : label.toLowerCase());

/** How a guest paid, inside a sentence: "card", "bank debit", "Zelle". */
export function paymentMethodWords(method: PaymentMethod): string {
  return inWords(PAYMENT_METHOD_LABELS[method]);
}

/** How an owner was paid, inside a sentence: "direct deposit", "Zelle". */
export function payoutMethodWords(method: PayoutMethod): string {
  return inWords(PAYOUT_METHOD_LABELS[method]);
}
