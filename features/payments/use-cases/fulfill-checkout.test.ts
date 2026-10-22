import type Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  retrieveSessionForFulfill: vi.fn(),
  getPayment: vi.fn(),
  getPaymentBySession: vi.fn(),
  alertTeam: vi.fn(),
  runUseCase: vi.fn(),
  claimStripeEvent: vi.fn(),
  markStripeEventProcessed: vi.fn(),
  markStripeEventFailed: vi.fn(),
  syncRefundsFlow: vi.fn(),
}));
vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/shared/lib/use-case", () => ({
  runUseCase: m.runUseCase,
  inTransaction: async (work: (tx: unknown) => Promise<unknown>) => work({}),
}));
vi.mock("@/features/payments/stripe/checkout", () => ({
  retrieveSessionForFulfill: m.retrieveSessionForFulfill,
}));
vi.mock("@/features/payments/queries/payments.reads", () => ({
  getPayment: m.getPayment,
  getPaymentBySession: m.getPaymentBySession,
}));
vi.mock("@/features/messaging/alerts", () => ({ alertTeam: m.alertTeam }));
vi.mock("@/features/payments/queries/stripe-events.writes", () => ({
  claimStripeEvent: m.claimStripeEvent,
  markStripeEventProcessed: m.markStripeEventProcessed,
  markStripeEventFailed: m.markStripeEventFailed,
}));
vi.mock("@/features/owner-payouts/use-cases", () => ({
  disconnectStripeAccount: vi.fn(),
  handleBankPayoutFailed: vi.fn(),
  syncByStripeAccountFlow: vi.fn(),
}));
// The use cases are only passed to runUseCase here; their own tests cover them.
vi.mock("./attach-checkout-session", () => ({ attachCheckoutSession: "attachCheckoutSession" }));
vi.mock("./expire-checkout", () => ({ expireCheckout: "expireCheckout" }));
vi.mock("./record-checkout-payment", () => ({ recordCheckoutPayment: "recordCheckoutPayment" }));
vi.mock("./checkout-payment-failed", () => ({ checkoutPaymentFailed: "checkoutPaymentFailed" }));
vi.mock("./sync-dispute", () => ({ syncDispute: "syncDispute" }));
vi.mock("./sync-refunds.flow", () => ({ syncRefundsFlow: m.syncRefundsFlow }));

const { fulfillCheckoutFlow } = await import("./fulfill-checkout.flow");
const { handleStripeEventFlow } = await import("./handle-stripe-event.flow");

function session(p: Partial<Stripe.Checkout.Session>): Stripe.Checkout.Session {
  return {
    id: "cs_1",
    status: "complete",
    payment_status: "paid",
    amount_total: 50_000,
    url: null,
    expires_at: 1_760_001_800,
    metadata: { payment_id: "pay1", trip_id: "trip1", trip_ref: "KOS-1042" },
    customer_details: { email: "ana@example.com", name: "Ana" },
    payment_intent: "pi_1",
    ...p,
  } as unknown as Stripe.Checkout.Session;
}

const pay = { id: "pay1", tripId: "trip1", stripeCheckoutSessionId: "cs_1" };

beforeEach(() => {
  vi.clearAllMocks();
  m.getPaymentBySession.mockResolvedValue(pay);
  m.runUseCase.mockImplementation(async (uc: string) =>
    uc === "recordCheckoutPayment"
      ? { kind: "recorded", tripId: "trip1", paymentId: "pay1", reserve: "reserved" }
      : uc === "expireCheckout"
        ? { tripDeleted: false }
        : undefined
  );
});

describe("fulfillCheckoutFlow", () => {
  it("re-reads the session from Stripe and records it, as Stripe", async () => {
    m.retrieveSessionForFulfill.mockResolvedValue(session({}));
    const out = await fulfillCheckoutFlow(session({ payment_status: "unpaid" }), "webhook");
    expect(m.retrieveSessionForFulfill).toHaveBeenCalledWith("cs_1");
    expect(out.kind).toBe("recorded");
    expect(m.runUseCase).toHaveBeenCalledWith(
      "recordCheckoutPayment",
      {
        paymentId: "pay1",
        facts: expect.objectContaining({ outcome: "paid", amountCents: 50_000 }),
      },
      { kind: "STRIPE", eventId: null }
    );
  });

  it("alerts the team about a paid session that belongs to no payment", async () => {
    m.retrieveSessionForFulfill.mockResolvedValue(session({ metadata: {} }));
    m.getPaymentBySession.mockResolvedValue(null);
    expect(await fulfillCheckoutFlow("cs_1", "return")).toEqual({ kind: "unknown_session" });
    expect(m.alertTeam).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeKey: "team:unknown_session:cs_1" })
    );
  });

  it("doesn't trust metadata pointing at a payment with another session", async () => {
    m.retrieveSessionForFulfill.mockResolvedValue(session({}));
    m.getPaymentBySession.mockResolvedValue(null);
    m.getPayment.mockResolvedValue({ ...pay, stripeCheckoutSessionId: "cs_other" });
    expect((await fulfillCheckoutFlow("cs_1", "webhook")).kind).toBe("unknown_session");
  });

  it("attaches a session found by its metadata before recording", async () => {
    m.retrieveSessionForFulfill.mockResolvedValue(session({}));
    m.getPaymentBySession.mockResolvedValue(null);
    m.getPayment.mockResolvedValue({ ...pay, stripeCheckoutSessionId: null });
    await fulfillCheckoutFlow("cs_1", "sweeper");
    expect(m.runUseCase.mock.calls.map((c) => c[0])).toEqual([
      "attachCheckoutSession",
      "recordCheckoutPayment",
    ]);
    expect(m.runUseCase.mock.calls[1][2]).toEqual({ kind: "CRON", job: "expire-checkouts" });
  });

  it("expires an expired session and reports an open one", async () => {
    m.retrieveSessionForFulfill.mockResolvedValue(
      session({ status: "expired", payment_status: "unpaid" })
    );
    expect(await fulfillCheckoutFlow("cs_1", "sweeper")).toEqual({
      kind: "expired",
      tripId: "trip1",
    });
    m.retrieveSessionForFulfill.mockResolvedValue(
      session({ status: "open", payment_status: "unpaid" })
    );
    expect(await fulfillCheckoutFlow("cs_1", "return")).toEqual({ kind: "open", tripId: "trip1" });
    expect(m.alertTeam).not.toHaveBeenCalled();
  });
});

function event(type: string, object: unknown): Stripe.Event {
  return {
    id: "evt_1",
    type,
    livemode: false,
    created: 1,
    data: { object },
  } as unknown as Stripe.Event;
}

describe("handleStripeEventFlow", () => {
  it("handles an event once", async () => {
    m.claimStripeEvent.mockResolvedValue("already_processed");
    await handleStripeEventFlow(event("checkout.session.expired", { id: "cs_1" }));
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("throws for an event another delivery is handling, so Stripe retries", async () => {
    m.claimStripeEvent.mockResolvedValue("in_progress");
    await expect(
      handleStripeEventFlow(event("checkout.session.expired", { id: "cs_1" }))
    ).rejects.toThrow();
  });

  it("dispatches and marks the event processed", async () => {
    m.claimStripeEvent.mockResolvedValue("claimed");
    await handleStripeEventFlow(event("checkout.session.expired", { id: "cs_1" }));
    expect(m.runUseCase).toHaveBeenCalledWith(
      "expireCheckout",
      { sessionId: "cs_1" },
      { kind: "STRIPE", eventId: "evt_1" }
    );
    expect(m.markStripeEventProcessed).toHaveBeenCalledWith({}, "evt_1");
  });

  it("syncs refunds by the charge's intent", async () => {
    m.claimStripeEvent.mockResolvedValue("claimed");
    await handleStripeEventFlow(event("charge.refunded", { id: "ch_1", payment_intent: "pi_1" }));
    expect(m.syncRefundsFlow).toHaveBeenCalledWith("pi_1");
  });

  it("marks a failed handler and rethrows", async () => {
    m.claimStripeEvent.mockResolvedValue("claimed");
    m.runUseCase.mockRejectedValue(new Error("boom"));
    await expect(
      handleStripeEventFlow(event("checkout.session.async_payment_failed", { id: "cs_1" }))
    ).rejects.toThrow("boom");
    expect(m.markStripeEventFailed).toHaveBeenCalledWith({}, "evt_1", expect.any(Error));
    expect(m.markStripeEventProcessed).not.toHaveBeenCalled();
  });
});
