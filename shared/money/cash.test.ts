import { describe, expect, it } from "vitest";
import { cashFigures, type CashRow } from "./cash";
import { lostDisputeCents, paidCents, receivedCents, refundedCents } from "./paid";
import type { DisputeFact, PaymentFact, RefundFact } from "./types";

const payment = (id: string, amountCents: number, state: PaymentFact["state"]): PaymentFact => ({
  id,
  amountCents,
  state,
  method: "CARD",
  receivedAt: null,
  stripeFeeCents: null,
});
const refund = (
  id: string,
  amountCents: number,
  kind: RefundFact["kind"],
  status: RefundFact["status"]
): RefundFact => ({
  id,
  paymentId: "p1",
  kind,
  amountCents,
  status,
  refundedAt: null,
  createdAt: new Date("2026-06-05T12:00:00Z"),
});
const dispute = (id: string, amountCents: number, status: DisputeFact["status"]): DisputeFact => ({
  id,
  paymentId: "p1",
  amountCents,
  status,
  closedAt: null,
});

/** A trip with a row in every state that counts and every one that doesn't. */
const trip = {
  payments: [
    payment("p1", 100_000, "SUCCEEDED"),
    payment("p2", 40_000, "SUCCEEDED"),
    payment("p3", 25_000, "PROCESSING"),
    payment("p4", 9_000, "FAILED"),
    payment("p5", 8_000, "PENDING"),
    payment("p6", 7_000, "CANCELLED"),
  ],
  refunds: [
    refund("r1", 10_000, "REFUND", "SUCCEEDED"),
    refund("r2", 6_000, "REFUND", "PENDING"),
    refund("r3", 5_000, "REFUND", "FAILED"),
    refund("r4", 4_000, "REFUND", "CANCELLED"),
    refund("r5", 40_000, "CORRECTION", "SUCCEEDED"),
  ],
  disputes: [
    dispute("d1", 20_000, "LOST"),
    dispute("d2", 3_000, "OPEN"),
    dispute("d3", 2_000, "WON"),
  ],
};

/** The trip's rows summed as cashRows groups them. */
function rowsOf(t: typeof trip): CashRow[] {
  const rows = new Map<string, CashRow>();
  const add = (key: string, row: CashRow) => {
    const seen = rows.get(key);
    rows.set(key, seen ? { ...row, cents: seen.cents + row.cents } : row);
  };
  for (const p of t.payments) {
    add(`P${p.state}`, { source: "PAYMENT", state: p.state, kind: null, cents: p.amountCents });
  }
  for (const r of t.refunds) {
    add(`R${r.status}${r.kind}`, {
      source: "REFUND",
      state: r.status,
      kind: r.kind,
      cents: r.amountCents,
    });
  }
  for (const d of t.disputes) {
    add(`D${d.status}`, { source: "DISPUTE", state: d.status, kind: null, cents: d.amountCents });
  }
  return [...rows.values()];
}

describe("cashFigures", () => {
  it("counts the rows paidCents counts", () => {
    expect(cashFigures(rowsOf(trip))).toEqual({
      receivedCents: receivedCents(trip),
      refundedCents: refundedCents(trip.refunds),
      lostDisputeCents: lostDisputeCents(trip.disputes),
      netCents: paidCents(trip),
    });
    expect(cashFigures(rowsOf(trip))).toEqual({
      receivedCents: 100_000,
      refundedCents: 10_000,
      lostDisputeCents: 20_000,
      netCents: 70_000,
    });
  });

  it("is 0 with nothing", () => {
    expect(cashFigures([])).toEqual({
      receivedCents: 0,
      refundedCents: 0,
      lostDisputeCents: 0,
      netCents: 0,
    });
  });
});
