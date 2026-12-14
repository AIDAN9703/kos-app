import type { DisputeStatus, PaymentState, RefundKind, RefundStatus } from "@/shared/domain/values";
import { sumCents } from "./cents";
import type { Cents } from "./types";

/**
 * Money in by the day it moved: sums of payments, refunds and disputes, one per value of the
 * columns that decide whether they count (finance.reads cashRows). The rows carry no rule;
 * cashFigures picks the ones paidCents counts, so a period's net and a trip's paid agree.
 */
export type CashRow =
  | { source: "PAYMENT"; state: PaymentState; kind: null; cents: Cents }
  | { source: "REFUND"; state: RefundStatus; kind: RefundKind; cents: Cents }
  | { source: "DISPUTE"; state: DisputeStatus; kind: null; cents: Cents };

export interface CashFigures {
  receivedCents: Cents;
  refundedCents: Cents;
  lostDisputeCents: Cents;
  netCents: Cents;
}

/**
 * paidCents' rules over the rows (rule 8.5): received = SUCCEEDED payments less SUCCEEDED
 * corrections; refunded = SUCCEEDED refunds of kind REFUND; lost = LOST disputes;
 * net = received − refunded − lost.
 */
export function cashFigures(rows: readonly CashRow[]): CashFigures {
  const sum = (counts: (r: CashRow) => boolean) =>
    sumCents(rows.filter(counts).map((r) => r.cents));
  const received =
    sum((r) => r.source === "PAYMENT" && r.state === "SUCCEEDED") -
    sum((r) => r.source === "REFUND" && r.kind === "CORRECTION" && r.state === "SUCCEEDED");
  const refunded = sum(
    (r) => r.source === "REFUND" && r.kind === "REFUND" && r.state === "SUCCEEDED"
  );
  const lost = sum((r) => r.source === "DISPUTE" && r.state === "LOST");
  return {
    receivedCents: received,
    refundedCents: refunded,
    lostDisputeCents: lost,
    netCents: received - refunded - lost,
  };
}
