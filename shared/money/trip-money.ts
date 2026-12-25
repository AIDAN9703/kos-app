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

/** Every money figure for one trip, worked out from its facts. trip_figures keeps moneyStanding's part for reports. */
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

/** tripMoney's fields that don't depend on the day: what may be stored. */
export type MoneyStanding = Omit<TripMoney, "requiredToReserveCents" | "overdue" | "options">;

/**
 * The trip's money whatever the day. A LOST or CANCELLED trip owes nothing
 * and is owed nothing back: what happens to its money is a staff decision,
 * so its balance and refund due are 0.
 */
export function moneyStanding(f: TripMoneyFacts): MoneyStanding {
  const closed = f.stage === "LOST" || f.stage === "CANCELLED";
  const total = tripTotalCents(f.lines);
  const received = receivedCents(f);
  const refunded = refundedCents(f.refunds);
  const paid = paidCents(f);
  const deposit = depositCents(total, f.schedule.depositBps);
  return {
    totalCents: total,
    feeCents: sumCents(f.lines.filter((l) => l.kind === "SERVICE_FEE").map((l) => l.amountCents)),
    receivedCents: received,
    refundedCents: refunded,
    paidCents: paid,
    clearingCents: clearingCents(f.payments),
    balanceCents: closed ? 0 : Math.max(0, total - paid),
    refundDueCents: closed ? 0 : Math.max(0, paid - total),
    depositCents: deposit,
    dueDate: balanceDueDate(f.schedule),
    status: paymentStatus({
      totalCents: total,
      paidCents: paid,
      receivedCents: received,
      refundedCents: refunded,
      depositCents: deposit,
    }),
    disputed: hasOpenDispute(f.disputes),
  };
}

/**
 * The trip's money on a given region-local day: its standing, plus what that
 * day decides.
 *
 * Nothing is offered while a payment is clearing. A second checkout would ask
 * for the same money twice, and on a Quoted trip it would turn the clearing
 * payment's busy row back into an expiring checkout hold.
 */
export function tripMoney(f: TripMoneyFacts, today: LocalDate): TripMoney {
  const standing = moneyStanding(f);
  const { totalCents, paidCents, dueDate } = standing;
  return {
    ...standing,
    requiredToReserveCents: requiredToReserveCents({
      totalCents,
      depositBps: f.schedule.depositBps,
      dueDate,
      today,
    }),
    overdue: isOverdue({
      dueDate,
      today,
      balanceCents: standing.balanceCents,
      clearingCents: standing.clearingCents,
      payLater: f.schedule.payLater,
      stage: f.stage,
    }),
    options:
      standing.clearingCents > 0
        ? []
        : checkoutOptions({
            stage: f.stage,
            totalCents,
            paidCents,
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
