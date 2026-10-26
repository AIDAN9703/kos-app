import type { LocalDate } from "@/shared/domain/local-time";
import type { LineKind, PaymentStatus } from "@/shared/domain/values";
import { tripMoney } from "./trip-money";
import type { Cents, TripMoneyFacts } from "./types";

/** What every receipt says (rule 8.6): paid today, paid in total, what's left and when it's due. */
export interface Receipt {
  paidTodayCents: Cents;
  paidTotalCents: Cents;
  leftCents: Cents;
  /** Null when nothing is left to pay. */
  dueDate: LocalDate | null;
  status: PaymentStatus;
  lines: { label: string; amountCents: Cents }[];
}

/** A line's name for the guest when it has no label of its own (the receipt, the money card). */
export const GUEST_LINE_LABELS: Record<LineKind, string> = {
  CHARTER: "Charter",
  CLEANING: "Cleaning",
  ADD_ON: "Add-on",
  SERVICE_FEE: "Service fee",
  DISCOUNT: "Discount",
  REFUND_CREDIT: "Refund",
  TAX: "Tax",
  OTHER: "Other",
};

/**
 * The receipt for one payment on the trip. lineLabels maps an index in
 * facts.lines to its label (trip_line.label); a line without one is named by
 * its kind. A correction isn't a refund, so it never shows as one.
 */
export function receipt(i: {
  facts: TripMoneyFacts;
  paymentId: string;
  today: LocalDate;
  lineLabels: Map<number, string>;
}): Receipt {
  const payment = i.facts.payments.find((p) => p.id === i.paymentId);
  if (!payment) throw new RangeError(`Payment ${i.paymentId} isn't on trip ${i.facts.tripId}`);
  const money = tripMoney(i.facts, i.today);
  return {
    paidTodayCents: payment.amountCents,
    paidTotalCents: money.paidCents,
    leftCents: money.balanceCents,
    dueDate: money.balanceCents > 0 ? money.dueDate : null,
    status: money.status,
    lines: i.facts.lines.map((l, index) => ({
      label: i.lineLabels.get(index) ?? GUEST_LINE_LABELS[l.kind],
      amountCents: l.amountCents,
    })),
  };
}
