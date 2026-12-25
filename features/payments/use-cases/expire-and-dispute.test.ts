import type Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/shared/lib/use-case";

const m = vi.hoisted(() => ({
  getPayment: vi.fn(),
  getPaymentBySession: vi.fn(),
  getPaymentByIntent: vi.fn(),
  getPaymentTripContext: vi.fn(),
  listOtherPendingCheckouts: vi.fn(),
  listDisputesForTrip: vi.fn(),
  closePayment: vi.fn(),
  lockPayment: vi.fn(),
  relinkLegacyDispute: vi.fn(),
  upsertDispute: vi.fn(),
  cancelOpenCheckouts: vi.fn(),
  lockTrip: vi.fn(),
  deleteAbandonedInstantBook: vi.fn(),
  revertCheckoutHold: vi.fn(),
  logEvent: vi.fn(),
  alertTeam: vi.fn(),
  expireCheckoutSessionsFlow: vi.fn(),
}));
vi.mock("@/features/payments/queries/payments.reads", () => ({
  getPayment: m.getPayment,
  getPaymentBySession: m.getPaymentBySession,
  getPaymentByIntent: m.getPaymentByIntent,
  getPaymentTripContext: m.getPaymentTripContext,
  listOtherPendingCheckouts: m.listOtherPendingCheckouts,
  listDisputesForTrip: m.listDisputesForTrip,
}));
vi.mock("@/features/payments/queries/payments.writes", () => ({
  closePayment: m.closePayment,
  lockPayment: m.lockPayment,
  relinkLegacyDispute: m.relinkLegacyDispute,
  upsertDispute: m.upsertDispute,
  cancelOpenCheckouts: m.cancelOpenCheckouts,
}));
vi.mock("@/features/trips/queries/trips.writes", () => ({ lockTrip: m.lockTrip }));
vi.mock("@/features/trips/use-cases/delete-abandoned-instant-book", () => ({
  deleteAbandonedInstantBook: m.deleteAbandonedInstantBook,
}));
vi.mock("@/features/availability/use-cases/revert-checkout-hold", () => ({
  revertCheckoutHold: m.revertCheckoutHold,
}));
vi.mock("@/features/history/log", () => ({ logEvent: m.logEvent }));
vi.mock("@/features/messaging/alerts", () => ({ alertTeam: m.alertTeam }));
vi.mock("./expire-checkout-sessions.flow", () => ({
  expireCheckoutSessionsFlow: m.expireCheckoutSessionsFlow,
}));

const { expireCheckout } = await import("./expire-checkout");
const { syncDispute } = await import("./sync-dispute");

const NOW = new Date("2026-10-22T15:00:00Z");
function harness() {
  const effects: (() => Promise<unknown>)[] = [];
  const ctx: Ctx = {
    tx: {} as Ctx["tx"],
    actor: { kind: "STRIPE", eventId: null },
    now: NOW,
    after: (e) => void effects.push(e),
  };
  return { ctx, effects, run: async () => Promise.all(effects.map((e) => e())) };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getPaymentBySession.mockResolvedValue({ id: "pay1", tripId: "trip1" });
  m.getPayment.mockResolvedValue({ id: "pay1", tripId: "trip1" });
  m.lockPayment.mockResolvedValue({
    id: "pay1",
    tripId: "trip1",
    state: "PENDING",
    amountCents: 50_000,
  });
  m.lockTrip.mockResolvedValue({ id: "trip1", stage: "QUOTED", hiddenUntilPaid: false });
  m.listOtherPendingCheckouts.mockResolvedValue([]);
  m.deleteAbandonedInstantBook.mockResolvedValue({ deleted: true });
  m.cancelOpenCheckouts.mockResolvedValue([]);
  m.getPaymentTripContext.mockResolvedValue({
    tripRef: "KOS-1042",
    timezone: "America/New_York",
    customer: { id: "c1", name: "Ana" },
  });
});

describe("expireCheckout", () => {
  it("cancels the payment and reverts a quote's checkout hold", async () => {
    const { ctx } = harness();
    expect(await expireCheckout(ctx, { sessionId: "cs_1" })).toEqual({ tripDeleted: false });
    expect(m.closePayment).toHaveBeenCalledWith(ctx.tx, "pay1", "CANCELLED");
    expect(m.revertCheckoutHold).toHaveBeenCalledWith(ctx, { tripId: "trip1" });
    expect(m.logEvent).toHaveBeenCalledExactlyOnceWith(
      ctx,
      expect.objectContaining({
        tripId: "trip1",
        type: "payment.checkout_expired",
        summary: "Checkout closed without a payment: $500.00",
      })
    );
  });

  it("says nothing in the history when the payment page never opened", async () => {
    m.lockPayment.mockResolvedValue({
      id: "pay1",
      tripId: "trip1",
      state: "PENDING",
      amountCents: 50_000,
      stripeCheckoutSessionId: null,
    });
    const { ctx } = harness();
    expect(await expireCheckout(ctx, { paymentId: "pay1" })).toEqual({ tripDeleted: false });
    expect(m.logEvent).not.toHaveBeenCalled();
    expect(m.revertCheckoutHold).toHaveBeenCalledOnce();
  });

  it("deletes an abandoned Instant Book trip", async () => {
    m.lockTrip.mockResolvedValue({ id: "trip1", stage: "QUOTED", hiddenUntilPaid: true });
    const { ctx } = harness();
    expect(await expireCheckout(ctx, { paymentId: "pay1" })).toEqual({ tripDeleted: true });
    expect(m.revertCheckoutHold).not.toHaveBeenCalled();
    // The trip is gone, and its history with it.
    expect(m.logEvent).not.toHaveBeenCalled();
  });

  it("leaves the trip alone while a newer checkout is open", async () => {
    m.lockTrip.mockResolvedValue({ id: "trip1", stage: "QUOTED", hiddenUntilPaid: true });
    m.listOtherPendingCheckouts.mockResolvedValue([
      { id: "pay2", checkoutExpiresAt: new Date(NOW.getTime() + 60_000), createdAt: NOW },
    ]);
    const { ctx } = harness();
    expect(await expireCheckout(ctx, { paymentId: "pay1" })).toEqual({ tripDeleted: false });
    expect(m.deleteAbandonedInstantBook).not.toHaveBeenCalled();
    expect(m.revertCheckoutHold).not.toHaveBeenCalled();
  });

  it("leaves a payment that was paid meanwhile", async () => {
    m.lockPayment.mockResolvedValue({ id: "pay1", tripId: "trip1", state: "SUCCEEDED" });
    const { ctx } = harness();
    await expireCheckout(ctx, { sessionId: "cs_1" });
    expect(m.closePayment).not.toHaveBeenCalled();
  });

  it("leaves the trip when Stripe reports a session we closed ourselves", async () => {
    m.lockTrip.mockResolvedValue({ id: "trip1", stage: "QUOTED", hiddenUntilPaid: true });
    m.lockPayment.mockResolvedValue({ id: "pay1", tripId: "trip1", state: "CANCELLED" });
    const { ctx } = harness();
    expect(await expireCheckout(ctx, { sessionId: "cs_1" })).toEqual({ tripDeleted: false });
    expect(m.deleteAbandonedInstantBook).not.toHaveBeenCalled();
    // The clean-up, which asks by the payment, still clears the trip.
    expect(await expireCheckout(ctx, { paymentId: "pay1" })).toEqual({ tripDeleted: true });
  });

  it("keeps a booked trip's TRIP row", async () => {
    m.lockTrip.mockResolvedValue({ id: "trip1", stage: "RESERVED", hiddenUntilPaid: false });
    const { ctx } = harness();
    await expireCheckout(ctx, { sessionId: "cs_1" });
    expect(m.revertCheckoutHold).not.toHaveBeenCalled();
  });
});

function dispute(p: Partial<Stripe.Dispute> = {}): Stripe.Dispute {
  return {
    id: "dp_1",
    amount: 50_000,
    status: "needs_response",
    reason: "fraudulent",
    created: 1_760_000_000,
    payment_intent: "pi_1",
    evidence_details: { due_by: 1_760_600_000 },
    ...p,
  } as unknown as Stripe.Dispute;
}

describe("syncDispute", () => {
  beforeEach(() => {
    m.getPaymentByIntent.mockResolvedValue({ id: "pay1", tripId: "trip1" });
    m.lockPayment.mockResolvedValue({ id: "pay1", tripId: "trip1" });
    m.listDisputesForTrip.mockResolvedValue([]);
    m.upsertDispute.mockResolvedValue({ id: "d1", changed: true, before: null });
  });

  it("opens a dispute, with the deadline, and alerts once per status", async () => {
    const { ctx, run } = harness();
    await syncDispute(ctx, { dispute: dispute() });
    expect(m.upsertDispute).toHaveBeenCalledWith(ctx.tx, {
      paymentId: "pay1",
      stripeDisputeId: "dp_1",
      amountCents: 50_000,
      status: "OPEN",
      reason: "fraudulent",
      evidenceDueAt: new Date(1_760_600_000 * 1000),
      openedAt: new Date(1_760_000_000 * 1000),
      closedAt: null,
    });
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ type: "dispute.opened" })
    );
    await run();
    expect(m.alertTeam).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeKey: "team:dispute:dp_1:OPEN" })
    );
    // No tick on file (a trip from before terms were recorded): the alert says so.
    expect(m.alertTeam.mock.calls[0][0].lines).toContainEqual({
      label: "Terms accepted",
      value: "Not recorded",
    });
  });

  it("gives the team the guest's terms acceptance for an open dispute", async () => {
    m.lockTrip.mockResolvedValue({
      id: "trip1",
      stage: "RESERVED",
      hiddenUntilPaid: false,
      termsAcceptedAt: new Date("2026-10-20T18:30:00Z"),
      termsVersion: "2025-05-22",
      termsAcceptedIp: "203.0.113.7",
    });
    const { ctx, run } = harness();
    await syncDispute(ctx, { dispute: dispute() });
    await run();
    expect(m.alertTeam.mock.calls[0][0].lines).toContainEqual({
      label: "Terms accepted",
      value: "Oct 20, 2026 2:30 PM EDT, the terms of 5/22/25, from 203.0.113.7",
    });
  });

  it("takes over a legacy placeholder for the same payment", async () => {
    const placeholder = {
      id: "d0",
      stripeDisputeId: "legacy:pay1",
      status: "OPEN",
      closedAt: null,
      amountCents: 50_000,
      evidenceDueAt: null,
    };
    m.listDisputesForTrip.mockResolvedValue([placeholder]);
    m.relinkLegacyDispute.mockResolvedValue(true);
    m.upsertDispute.mockResolvedValue({ id: "d0", changed: true, before: placeholder });
    const { ctx } = harness();
    await syncDispute(ctx, { dispute: dispute({ status: "lost" }) });
    expect(m.relinkLegacyDispute).toHaveBeenCalledWith(ctx.tx, {
      paymentId: "pay1",
      stripeDisputeId: "dp_1",
    });
    expect(m.upsertDispute).toHaveBeenCalledWith(
      ctx.tx,
      expect.objectContaining({ status: "LOST", closedAt: NOW })
    );
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ type: "dispute.closed" })
    );
    expect(m.cancelOpenCheckouts).toHaveBeenCalled();
  });

  it("does nothing when Stripe says nothing new", async () => {
    m.upsertDispute.mockResolvedValue({ id: "d1", changed: false, before: {} });
    const { ctx, effects } = harness();
    await syncDispute(ctx, { dispute: dispute() });
    expect(m.logEvent).not.toHaveBeenCalled();
    expect(effects).toHaveLength(0);
  });

  it("ignores a dispute on an intent we don't know", async () => {
    m.getPaymentByIntent.mockResolvedValue(null);
    const { ctx } = harness();
    await syncDispute(ctx, { dispute: dispute() });
    expect(m.lockTrip).not.toHaveBeenCalled();
  });
});
