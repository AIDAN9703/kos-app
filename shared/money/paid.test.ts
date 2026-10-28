import { describe, expect, it } from "vitest";
import {
  clearingCents,
  hasOpenDispute,
  keptCents,
  lostDisputeCents,
  paidCents,
  paymentStatus,
  pendingRefundCents,
  receivedCents,
  refundableCents,
  refundedCents,
} from "./paid";
import type { DisputeFact, PaymentFact, RefundFact } from "./types";

const payment = (
  p: Partial<PaymentFact> & Pick<PaymentFact, "id" | "amountCents">
): PaymentFact => ({
  state: "SUCCEEDED",
  method: "CARD",
  receivedAt: new Date("2026-06-01T12:00:00Z"),
  stripeFeeCents: null,
  ...p,
});
const refund = (
  r: Partial<RefundFact> & Pick<RefundFact, "id" | "paymentId" | "amountCents">
): RefundFact => ({
  kind: "REFUND",
  status: "SUCCEEDED",
  refundedAt: new Date("2026-06-05T12:00:00Z"),
  createdAt: new Date("2026-06-05T12:00:00Z"),
  ...r,
});
const dispute = (
  d: Partial<DisputeFact> & Pick<DisputeFact, "id" | "paymentId" | "amountCents">
): DisputeFact => ({
  status: "OPEN",
  closedAt: null,
  ...d,
});

const payments = [
  payment({ id: "p1", amountCents: 50_000 }),
  payment({ id: "p2", amountCents: 30_000, method: "ZELLE" }),
  payment({ id: "p3", amountCents: 20_000, state: "PROCESSING", method: "BANK_DEBIT" }),
  payment({ id: "p4", amountCents: 40_000, state: "PENDING", method: null }),
  payment({ id: "p5", amountCents: 10_000, state: "FAILED" }),
  payment({ id: "p6", amountCents: 10_000, state: "CANCELLED" }),
];

describe("receivedCents", () => {
  it("counts SUCCEEDED payments only", () => {
    expect(receivedCents({ payments, refunds: [] })).toBe(80_000);
  });

  it("takes off SUCCEEDED corrections: a mistaken payment was never received", () => {
    const refunds = [
      refund({ id: "c1", paymentId: "p2", amountCents: 30_000, kind: "CORRECTION" }),
      refund({ id: "r1", paymentId: "p1", amountCents: 5_000 }),
      refund({
        id: "c2",
        paymentId: "p1",
        amountCents: 1_000,
        kind: "CORRECTION",
        status: "FAILED",
      }),
    ];
    expect(receivedCents({ payments, refunds })).toBe(50_000);
  });

  it("is 0 with nothing", () => {
    expect(receivedCents({ payments: [], refunds: [] })).toBe(0);
  });
});

describe("clearingCents", () => {
  it("is the PROCESSING payments", () => {
    expect(clearingCents(payments)).toBe(20_000);
    expect(clearingCents([])).toBe(0);
  });
});

describe("refundedCents", () => {
  it("counts SUCCEEDED refunds of kind REFUND only", () => {
    const refunds = [
      refund({ id: "r1", paymentId: "p1", amountCents: 5_000 }),
      refund({
        id: "r2",
        paymentId: "p1",
        amountCents: 7_000,
        status: "PENDING",
        refundedAt: null,
      }),
      refund({ id: "r3", paymentId: "p1", amountCents: 9_000, status: "FAILED" }),
      refund({ id: "r4", paymentId: "p1", amountCents: 2_000, status: "CANCELLED" }),
      refund({ id: "c1", paymentId: "p2", amountCents: 30_000, kind: "CORRECTION" }),
    ];
    expect(refundedCents(refunds)).toBe(5_000);
  });
});

describe("lostDisputeCents and hasOpenDispute", () => {
  const disputes = [
    dispute({ id: "d1", paymentId: "p1", amountCents: 50_000 }),
    dispute({
      id: "d2",
      paymentId: "p2",
      amountCents: 30_000,
      status: "LOST",
      closedAt: new Date(),
    }),
    dispute({ id: "d3", paymentId: "p2", amountCents: 1_000, status: "WON", closedAt: new Date() }),
  ];

  it("counts LOST disputes only", () => {
    expect(lostDisputeCents(disputes)).toBe(30_000);
    expect(lostDisputeCents([])).toBe(0);
  });

  it("knows when a dispute is open", () => {
    expect(hasOpenDispute(disputes)).toBe(true);
    expect(hasOpenDispute(disputes.slice(1))).toBe(false);
    expect(hasOpenDispute([])).toBe(false);
  });
});

describe("paidCents", () => {
  const two = [
    payment({ id: "p1", amountCents: 60_000 }),
    payment({ id: "p2", amountCents: 40_000 }),
  ];

  it("is received − refunded − lost disputes", () => {
    expect(paidCents({ payments: two, refunds: [], disputes: [] })).toBe(100_000);
  });

  it("doesn't count a pending refund yet", () => {
    const refunds = [
      refund({
        id: "r1",
        paymentId: "p1",
        amountCents: 20_000,
        status: "PENDING",
        refundedAt: null,
      }),
    ];
    expect(paidCents({ payments: two, refunds, disputes: [] })).toBe(100_000);
  });

  it("still counts money under an open dispute", () => {
    const disputes = [dispute({ id: "d1", paymentId: "p1", amountCents: 60_000 })];
    expect(paidCents({ payments: two, refunds: [], disputes })).toBe(100_000);
  });

  it("takes off a lost dispute", () => {
    const disputes = [
      dispute({
        id: "d1",
        paymentId: "p1",
        amountCents: 60_000,
        status: "LOST",
        closedAt: new Date(),
      }),
    ];
    expect(paidCents({ payments: two, refunds: [], disputes })).toBe(40_000);
  });

  it("takes off a succeeded refund and a correction", () => {
    const refunds = [
      refund({ id: "r1", paymentId: "p1", amountCents: 10_000 }),
      refund({ id: "c1", paymentId: "p2", amountCents: 40_000, kind: "CORRECTION" }),
    ];
    expect(paidCents({ payments: two, refunds, disputes: [] })).toBe(50_000);
  });
});

describe("refundableCents", () => {
  const refunds = [
    refund({ id: "r1", paymentId: "p1", amountCents: 10_000 }),
    refund({ id: "r2", paymentId: "p1", amountCents: 5_000, status: "PENDING", refundedAt: null }),
    refund({ id: "r3", paymentId: "p1", amountCents: 20_000, status: "FAILED" }),
    refund({ id: "r4", paymentId: "p1", amountCents: 20_000, status: "CANCELLED" }),
    refund({ id: "r5", paymentId: "p2", amountCents: 30_000 }),
  ];

  it("is the amount less live refunds (pending and succeeded) on that payment", () => {
    expect(refundableCents("p1", { payments, refunds })).toBe(35_000);
  });

  it("counts corrections as live", () => {
    const corrected = [
      refund({ id: "c1", paymentId: "p1", amountCents: 50_000, kind: "CORRECTION" }),
    ];
    expect(refundableCents("p1", { payments, refunds: corrected })).toBe(0);
  });

  it("is never below 0", () => {
    expect(
      refundableCents("p2", {
        payments,
        refunds: [...refunds, refund({ id: "r6", paymentId: "p2", amountCents: 5_000 })],
      })
    ).toBe(0);
  });

  it("is 0 for a payment that hasn't succeeded, or isn't on the trip", () => {
    expect(refundableCents("p3", { payments, refunds })).toBe(0);
    expect(refundableCents("p4", { payments, refunds })).toBe(0);
    expect(refundableCents("nope", { payments, refunds })).toBe(0);
  });
});

describe("paymentStatus", () => {
  const base = { totalCents: 100_000, depositCents: 50_000, refundedCents: 0 };

  it("is UNPAID when nothing was received", () => {
    expect(paymentStatus({ ...base, paidCents: 0, receivedCents: 0 })).toBe("UNPAID");
  });

  it("is REFUNDED when everything received went back", () => {
    expect(
      paymentStatus({ ...base, paidCents: 0, receivedCents: 50_000, refundedCents: 50_000 })
    ).toBe("REFUNDED");
    // A lost dispute also leaves nothing paid.
    expect(paymentStatus({ ...base, paidCents: 0, receivedCents: 50_000 })).toBe("REFUNDED");
  });

  it("is OVERPAID above the total, even after a refund", () => {
    expect(paymentStatus({ ...base, paidCents: 120_000, receivedCents: 120_000 })).toBe("OVERPAID");
    expect(
      paymentStatus({ ...base, paidCents: 110_000, receivedCents: 120_000, refundedCents: 10_000 })
    ).toBe("OVERPAID");
  });

  it("is PARTLY_REFUNDED after any refund that leaves money paid", () => {
    expect(
      paymentStatus({ ...base, paidCents: 90_000, receivedCents: 100_000, refundedCents: 10_000 })
    ).toBe("PARTLY_REFUNDED");
    expect(
      paymentStatus({ ...base, paidCents: 100_000, receivedCents: 110_000, refundedCents: 10_000 })
    ).toBe("PARTLY_REFUNDED");
  });

  it("is PAID at the total", () => {
    expect(paymentStatus({ ...base, paidCents: 100_000, receivedCents: 100_000 })).toBe("PAID");
  });

  it("is DEPOSIT_PAID from the deposit up", () => {
    expect(paymentStatus({ ...base, paidCents: 50_000, receivedCents: 50_000 })).toBe(
      "DEPOSIT_PAID"
    );
    expect(paymentStatus({ ...base, paidCents: 75_000, receivedCents: 75_000 })).toBe(
      "DEPOSIT_PAID"
    );
  });

  it("is PARTLY_PAID below the deposit", () => {
    expect(paymentStatus({ ...base, paidCents: 49_999, receivedCents: 49_999 })).toBe(
      "PARTLY_PAID"
    );
  });
});

describe("keptCents", () => {
  const two = [
    payment({ id: "p1", amountCents: 60_000 }),
    payment({ id: "p2", amountCents: 40_000, method: "ZELLE" }),
  ];

  it("is paid while nothing is on its way back", () => {
    expect(keptCents({ payments: two, refunds: [], disputes: [] })).toBe(100_000);
  });

  it("leaves out a refund that isn't sent yet, card or Zelle, but paid still counts it", () => {
    const refunds = [
      refund({ id: "r1", paymentId: "p1", amountCents: 60_000 }),
      refund({ id: "r2", paymentId: "p2", amountCents: 30_000, status: "PENDING", refundedAt: null }),
    ];
    expect(paidCents({ payments: two, refunds, disputes: [] })).toBe(40_000);
    expect(pendingRefundCents(refunds)).toBe(30_000);
    expect(keptCents({ payments: two, refunds, disputes: [] })).toBe(10_000);
  });

  it("counts a failed or cancelled refund as kept, and ignores corrections", () => {
    const refunds = [
      refund({ id: "r1", paymentId: "p1", amountCents: 10_000, status: "FAILED", refundedAt: null }),
      refund({ id: "r2", paymentId: "p2", amountCents: 5_000, status: "CANCELLED", refundedAt: null }),
      refund({ id: "c1", paymentId: "p2", amountCents: 1_000, kind: "CORRECTION", status: "PENDING", refundedAt: null }),
    ];
    expect(pendingRefundCents(refunds)).toBe(0);
    expect(keptCents({ payments: two, refunds: refunds.slice(0, 2), disputes: [] })).toBe(100_000);
  });
});
