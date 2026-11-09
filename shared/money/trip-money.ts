import type { LocalDate } from "@/shared/domain/local-time";
import type { CheckoutOption, PaymentStatus } from "@/shared/domain/values";
import { sumCents } from "./cents";
import { tripTotalCents } from "./lines";
import {
  clearingCents,
  hasOpenDispute,
  paidCents,
  paymentStatus,
  receivedCents,
  refundedCents,
} from "./paid";
import {
  balanceDueDate,
  checkoutOptions,
  depositCents,
  isOverdue,
  requiredToReserveCents,
} from "./schedule";
import type { Cents, TripMoneyFacts } from "./types";

/** Every money figure for one trip, worked out from its facts (never stored). */
export interface TripMoney {
  totalCents: Cents;
  feeCents: Cents;
  receivedCents: Cents;
  refundedCents: Cents;
  paidCents: Cents;
  clearingCents: Cents;
  balanceCents: Cents;
  refundDueCents: Cents;
  depositCents: Cents;
  dueDate: LocalDate | null;
  requiredToReserveCents: Cents;
  status: PaymentStatus;
  overdue: boolean;
  disputed: boolean;
  options: { option: CheckoutOption; amountCents: Cents }[];
}

/**
 * The trip's money on a given region-local day. A LOST or CANCELLED trip owes
 * nothing and is owed nothing back: what happens to its money is a staff
 * decision, so its balance and refund due are 0.
 *
 * Nothing is offered while a payment is clearing. A second checkout would ask
 * for the same money twice, and on a Quoted trip it would turn the clearing
 * payment's busy row back into an expiring checkout hold.
 */
export function tripMoney(f: TripMoneyFacts, today: LocalDate): TripMoney {
  const closed = f.stage === "LOST" || f.stage === "CANCELLED";
  const total = tripTotalCents(f.lines);
  const received = receivedCents(f);
  const refunded = refundedCents(f.refunds);
  const paid = paidCents(f);
  const clearing = clearingCents(f.payments);
  const deposit = depositCents(total, f.schedule.depositBps);
  const dueDate = balanceDueDate(f.schedule);
  const balance = closed ? 0 : Math.max(0, total - paid);
  return {
    totalCents: total,
    feeCents: sumCents(f.lines.filter((l) => l.kind === "SERVICE_FEE").map((l) => l.amountCents)),
    receivedCents: received,
    refundedCents: refunded,
    paidCents: paid,
    clearingCents: clearing,
    balanceCents: balance,
    refundDueCents: closed ? 0 : Math.max(0, paid - total),
    depositCents: deposit,
    dueDate,
    requiredToReserveCents: requiredToReserveCents({
      totalCents: total,
      depositBps: f.schedule.depositBps,
      dueDate,
      today,
    }),
    status: paymentStatus({
      totalCents: total,
      paidCents: paid,
      receivedCents: received,
      refundedCents: refunded,
      depositCents: deposit,
    }),
    overdue: isOverdue({
      dueDate,
      today,
      balanceCents: balance,
      payLater: f.schedule.payLater,
      stage: f.stage,
    }),
    disputed: hasOpenDispute(f.disputes),
    options:
      clearing > 0
        ? []
        : checkoutOptions({
            stage: f.stage,
            totalCents: total,
            paidCents: paid,
            depositBps: f.schedule.depositBps,
            dueDate,
            today,
          }),
  };
}

/**
 * What a Pay button asks for when it names one amount: the deposit when it's
 * offered, else the first option. Null with nothing to pay. Every screen that
 * says "Pay $X" uses this, so a trip asks for the same amount everywhere.
 */
export function payNowOf(options: TripMoney["options"]): TripMoney["options"][number] | null {
  return options.find((o) => o.option === "DEPOSIT") ?? options[0] ?? null;
}
