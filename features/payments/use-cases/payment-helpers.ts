import { formatInTimeZone } from "date-fns-tz";
import type { PaymentTripContext } from "@/features/payments/queries/payments.reads";
import type { CheckoutOption, PaymentMethod } from "@/shared/domain/values";
import { formatCents } from "@/shared/money";
import { getBaseUrl } from "@/shared/lib/utils/base-url";

/**
 * Small wording and link helpers the payment use cases and flows share.
 * Internal: not in the use-case barrel.
 */

/** The trip page a team alert links to. */
export function adminTripUrl(tripId: string): string {
  return `${getBaseUrl()}/admin/trips/${tripId}`;
}

const METHOD_WORDS: Record<PaymentMethod, string> = {
  CARD: "card",
  BANK_DEBIT: "bank debit",
  BNPL: "pay over time",
  ZELLE: "Zelle",
  CASH: "cash",
  CHECK: "check",
  WIRE: "wire",
  MARKETPLACE: "marketplace payout",
  OTHER: "other",
};

export function methodWords(method: PaymentMethod | null): string {
  return method ? METHOD_WORDS[method] : "card";
}

/** 5000 → "50", 3333 → "33.33". */
function percent(bps: number): string {
  return String(Number((bps / 100).toFixed(2)));
}

/**
 * What the guest sees at Stripe (4.1): "KOS-1042 · Deposit (50%)", "· Balance"
 * or "· Full payment", and the payment's description, "KOS-1042 · {boat} · {date}".
 */
export function describeCheckout(
  trip: PaymentTripContext,
  option: CheckoutOption
): { label: string; description: string; what: string } {
  const what =
    option === "DEPOSIT"
      ? `Deposit (${percent(trip.depositBps)}%)`
      : option === "BALANCE"
        ? "Balance"
        : "Full payment";
  const [first, ...more] = trip.boats;
  const parts = [trip.tripRef];
  if (first) {
    parts.push(more.length > 0 ? `${first.name} + ${more.length} more` : first.name);
    parts.push(formatInTimeZone(first.startsAt, trip.timezone, "EEE, MMM d, yyyy"));
  }
  return { label: `${trip.tripRef} · ${what}`, description: parts.join(" · "), what };
}

/** A team alert's "Amount" line. */
export function amountLine(cents: number): { label: string; value: string } {
  return { label: "Amount", value: formatCents(cents) };
}
