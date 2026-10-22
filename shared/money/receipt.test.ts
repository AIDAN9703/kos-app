import { describe, expect, it } from "vitest";
import { receipt } from "./receipt";
import type { LineFact, PaymentFact, TripMoneyFacts } from "./types";

const line = (kind: LineFact["kind"], amountCents: number): LineFact => ({
  kind,
  amountCents,
  tripBoatId: kind === "CHARTER" || kind === "CLEANING" ? "tb1" : null,
  kosCostCents: null,
  refundId: kind === "REFUND_CREDIT" ? "r1" : null,
});
const payment = (id: string, amountCents: number, p: Partial<PaymentFact> = {}): PaymentFact => ({
  id,
  amountCents,
  state: "SUCCEEDED",
  method: "ZELLE",
  receivedAt: new Date("2026-06-01T12:00:00Z"),
  stripeFeeCents: null,
  ...p,
});

const facts = (f: Partial<TripMoneyFacts> = {}): TripMoneyFacts => ({
  tripId: "t1",
  stage: "RESERVED",
  serviceFeeBps: 399,
  closedAt: null,
  lines: [line("CHARTER", 200_000), line("CLEANING", 15_000), line("SERVICE_FEE", 8_579)],
  payments: [payment("p1", 111_790)],
  refunds: [],
  disputes: [],
  boats: [],
  costs: [],
  commissions: [],
  schedule: {
    depositBps: 5000,
    balanceDueDays: 7,
    balanceDueOn: null,
    firstStartLocalDate: "2026-07-20",
    payLater: false,
  },
  ...f,
});

describe("receipt", () => {
  it("says what was paid today, in total, and what's left and when", () => {
    const labels = new Map([
      [0, "Charter · Azimut 55 (4 hours)"],
      [2, "Service fee"],
    ]);
    expect(
      receipt({ facts: facts(), paymentId: "p1", today: "2026-06-01", lineLabels: labels })
    ).toEqual({
      paidTodayCents: 111_790,
      paidTotalCents: 111_790,
      leftCents: 111_789,
      dueDate: "2026-07-13",
      status: "DEPOSIT_PAID",
      lines: [
        { label: "Charter · Azimut 55 (4 hours)", amountCents: 200_000 },
        { label: "Cleaning", amountCents: 15_000 },
        { label: "Service fee", amountCents: 8_579 },
      ],
    });
  });

  it("has no due date once nothing is left", () => {
    const paid = facts({ payments: [payment("p1", 111_790), payment("p2", 111_789)] });
    expect(
      receipt({ facts: paid, paymentId: "p2", today: "2026-07-10", lineLabels: new Map() })
    ).toMatchObject({
      paidTodayCents: 111_789,
      paidTotalCents: 223_579,
      leftCents: 0,
      dueDate: null,
      status: "PAID",
    });
  });

  it("names every line kind that has no label", () => {
    const all = facts({
      lines: [
        line("CHARTER", 1),
        line("CLEANING", 1),
        line("ADD_ON", 1),
        line("SERVICE_FEE", 1),
        line("DISCOUNT", -1),
        line("REFUND_CREDIT", -1),
        line("TAX", 1),
        line("OTHER", 1),
      ],
    });
    const r = receipt({ facts: all, paymentId: "p1", today: "2026-06-01", lineLabels: new Map() });
    expect(r.lines.map((l) => l.label)).toEqual([
      "Charter",
      "Cleaning",
      "Add-on",
      "Service fee",
      "Discount",
      "Refund",
      "Tax",
      "Other",
    ]);
  });

  it("doesn't count a correction as a refund", () => {
    const corrected = facts({
      payments: [payment("p1", 111_790), payment("p2", 50_000)],
      refunds: [
        {
          id: "c1",
          paymentId: "p2",
          kind: "CORRECTION",
          amountCents: 50_000,
          status: "SUCCEEDED",
          refundedAt: new Date(),
          createdAt: new Date(),
        },
      ],
    });
    const r = receipt({
      facts: corrected,
      paymentId: "p1",
      today: "2026-06-01",
      lineLabels: new Map(),
    });
    expect(r).toMatchObject({ paidTotalCents: 111_790, status: "DEPOSIT_PAID" });
  });

  it("refuses a payment that isn't on the trip", () => {
    expect(() =>
      receipt({ facts: facts(), paymentId: "p9", today: "2026-06-01", lineLabels: new Map() })
    ).toThrow(/isn't on trip t1/);
  });
});
