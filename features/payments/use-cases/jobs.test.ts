import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  runUseCase: vi.fn(),
  listStaleCheckouts: vi.fn(),
  listReconcileWork: vi.fn(),
  getPayment: vi.fn(),
  getRefund: vi.fn(),
  retrieveSessionForFulfill: vi.fn(),
  expireSessions: vi.fn(),
  fulfillCheckoutFlow: vi.fn(),
  listStripeRefunds: vi.fn(),
  createStripeRefund: vi.fn(),
  retrieveChargeFacts: vi.fn(),
  listDisputesForIntent: vi.fn(),
  retrieveDispute: vi.fn(),
}));
vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("@/features/payments/queries/payments.reads", () => ({
  listStaleCheckouts: m.listStaleCheckouts,
  listReconcileWork: m.listReconcileWork,
  getPayment: m.getPayment,
  getRefund: m.getRefund,
}));
vi.mock("@/features/payments/stripe/checkout", () => ({
  retrieveSessionForFulfill: m.retrieveSessionForFulfill,
  expireSessions: m.expireSessions,
}));
vi.mock("@/features/payments/stripe/refunds", () => ({
  listStripeRefunds: m.listStripeRefunds,
  createStripeRefund: m.createStripeRefund,
}));
vi.mock("@/features/payments/stripe/intents", () => ({
  retrieveChargeFacts: m.retrieveChargeFacts,
  listDisputesForIntent: m.listDisputesForIntent,
  retrieveDispute: m.retrieveDispute,
}));
vi.mock("./fulfill-checkout.flow", () => ({ fulfillCheckoutFlow: m.fulfillCheckoutFlow }));
vi.mock("./expire-checkout", () => ({ expireCheckout: "expireCheckout" }));
vi.mock("./apply-refund-list", () => ({ applyRefundList: "applyRefundList" }));
vi.mock("./enrich-stripe-payment", () => ({ enrichStripePayment: "enrichStripePayment" }));
vi.mock("./record-refund-result", () => ({ recordRefundResult: "recordRefundResult" }));
vi.mock("./sync-dispute", () => ({ syncDispute: "syncDispute" }));

const { expireStaleCheckoutsFlow } = await import("./expire-stale-checkouts.flow");
const { reconcileStripeFlow } = await import("./reconcile-stripe.flow");

const NOW = new Date("2026-10-22T15:00:00Z");
const cron = (job: string) => ({ kind: "CRON", job });

beforeEach(() => {
  vi.clearAllMocks();
  m.runUseCase.mockImplementation(async (uc: string) =>
    uc === "expireCheckout"
      ? { tripDeleted: true }
      : uc === "enrichStripePayment"
        ? { changed: true }
        : undefined
  );
});

describe("expireStaleCheckoutsFlow", () => {
  it("fulfills a session that was paid, and expires the rest at Stripe and here", async () => {
    m.listStaleCheckouts.mockResolvedValue([
      { paymentId: "p1", tripId: "t1", sessionId: "cs_paid", hidden: true },
      { paymentId: "p2", tripId: "t2", sessionId: "cs_open", hidden: false },
      { paymentId: "p3", tripId: "t3", sessionId: null, hidden: true },
    ]);
    m.retrieveSessionForFulfill.mockImplementation(async (id: string) => ({
      id,
      status: id === "cs_paid" ? "complete" : "open",
    }));
    const result = await expireStaleCheckoutsFlow(NOW);
    expect(m.fulfillCheckoutFlow).toHaveBeenCalledWith(
      expect.objectContaining({ id: "cs_paid" }),
      "sweeper"
    );
    expect(m.expireSessions).toHaveBeenCalledWith(["cs_open"]);
    expect(m.runUseCase.mock.calls.map((c) => c[1])).toEqual([
      { paymentId: "p2" },
      { paymentId: "p3" },
    ]);
    expect(m.runUseCase.mock.calls[0][2]).toEqual(cron("expire-checkouts"));
    expect(result).toEqual({
      ok: true,
      counts: { stale: 3, fulfilled: 1, expired: 2, tripsDeleted: 2, failed: 0 },
    });
  });

  it("keeps going past one that fails", async () => {
    m.listStaleCheckouts.mockResolvedValue([
      { paymentId: "p1", tripId: "t1", sessionId: "cs_1", hidden: false },
      { paymentId: "p2", tripId: "t2", sessionId: null, hidden: false },
    ]);
    m.retrieveSessionForFulfill.mockRejectedValue(new Error("Stripe down"));
    const result = await expireStaleCheckoutsFlow(NOW);
    expect(result.ok).toBe(false);
    expect(result.counts).toMatchObject({ failed: 1, expired: 1 });
  });
});

describe("reconcileStripeFlow", () => {
  const none = {
    missingFees: [],
    staleProcessing: [],
    pendingRefunds: [],
    legacyDisputes: [],
    openDisputes: [],
  };

  it("looks for a refund Stripe already made before asking again", async () => {
    m.listReconcileWork.mockResolvedValue({ ...none, pendingRefunds: ["r1", "r2"] });
    m.getRefund.mockImplementation(async (_q: unknown, id: string) => ({
      id,
      paymentId: "p1",
      amountCents: 1000,
    }));
    m.getPayment.mockResolvedValue({ id: "p1", tripId: "t1", stripePaymentIntentId: "pi_1" });
    m.listStripeRefunds.mockResolvedValue([{ id: "re_1", metadata: { refund_id: "r1" } }]);
    m.createStripeRefund.mockResolvedValue({ id: "re_2", status: "PENDING" });
    const result = await reconcileStripeFlow(NOW);
    expect(m.runUseCase).toHaveBeenCalledWith(
      "applyRefundList",
      { paymentIntentId: "pi_1", refunds: [{ id: "re_1", metadata: { refund_id: "r1" } }] },
      cron("stripe-reconcile"),
      { now: NOW }
    );
    expect(m.createStripeRefund).toHaveBeenCalledTimes(1);
    expect(m.createStripeRefund).toHaveBeenCalledWith({
      refundId: "r2",
      tripId: "t1",
      paymentIntentId: "pi_1",
      amountCents: 1000,
    });
    expect(result.counts.refundsRetried).toBe(2);
  });

  it("backfills fees, re-reads old clearing debits and refreshes disputes", async () => {
    m.listReconcileWork.mockResolvedValue({
      missingFees: ["p1"],
      staleProcessing: ["p2"],
      pendingRefunds: [],
      legacyDisputes: ["pi_9"],
      openDisputes: ["dp_1"],
    });
    m.getPayment.mockImplementation(async (_q: unknown, id: string) => ({
      id,
      stripePaymentIntentId: "pi_" + id,
      stripeCheckoutSessionId: "cs_" + id,
    }));
    m.retrieveChargeFacts.mockResolvedValue({
      chargeId: "ch_1",
      stripeFeeCents: 300,
      stripeMethodType: "card",
      method: "CARD",
    });
    m.fulfillCheckoutFlow.mockResolvedValue({ kind: "recorded" });
    m.listDisputesForIntent.mockResolvedValue([{ id: "dp_9" }]);
    m.retrieveDispute.mockResolvedValue({ id: "dp_1" });
    const result = await reconcileStripeFlow(NOW);
    expect(m.fulfillCheckoutFlow).toHaveBeenCalledWith("cs_p2", "sweeper");
    expect(m.runUseCase).toHaveBeenCalledWith(
      "syncDispute",
      { dispute: { id: "dp_9" } },
      cron("stripe-reconcile"),
      { now: NOW }
    );
    expect(result).toEqual({
      ok: true,
      counts: {
        feesFilled: 1,
        processingRechecked: 1,
        refundsRetried: 0,
        legacyDisputesSynced: 1,
        openDisputesSynced: 1,
        failed: 0,
      },
    });
  });
});
