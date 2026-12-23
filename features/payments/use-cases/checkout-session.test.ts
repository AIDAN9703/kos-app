import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/shared/lib/auth/actor";
import type { Ctx } from "@/shared/lib/use-case";

const m = vi.hoisted(() => ({
  NOW: new Date("2026-10-22T15:00:00Z"),
  effects: [] as (() => Promise<unknown>)[],
  createInstantBookTrip: vi.fn(),
  ensureStripeCustomerFlow: vi.fn(),
  prepareCheckout: vi.fn(),
  createCheckoutSession: vi.fn(),
  expireSessions: vi.fn(),
  alertTeam: vi.fn(),
  getPayment: vi.fn(),
  getPaymentBySession: vi.fn(),
  getPaymentTripContext: vi.fn(),
  listOtherPendingCheckouts: vi.fn(),
  attachSession: vi.fn(),
  closePayment: vi.fn(),
  lockPayment: vi.fn(),
  lockTrip: vi.fn(),
  deleteHiddenTrip: vi.fn(),
  getTrip: vi.fn(),
  lockTripBoats: vi.fn(),
  revertCheckoutHold: vi.fn(),
  holdTripDates: vi.fn(),
  expireCheckoutSessionsFlow: vi.fn(),
}));

// Each use case runs for real, with the actor it was given: that is what this file checks.
vi.mock("@/shared/lib/use-case", () => ({
  runUseCase: async <I, O>(
    uc: (ctx: Ctx, input: I) => Promise<O>,
    input: I,
    actor: Actor
  ): Promise<O> =>
    uc({ tx: {} as Ctx["tx"], actor, now: m.NOW, after: (e) => void m.effects.push(e) }, input),
  trySavepoint: async (ctx: Ctx, work: (sp: Ctx) => Promise<unknown>) => {
    try {
      return { ok: true, value: await work(ctx) };
    } catch (error) {
      return { ok: false, error };
    }
  },
}));
vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/features/trips/use-cases/create-instant-book-trip", () => ({
  createInstantBookTrip: m.createInstantBookTrip,
}));
vi.mock("./ensure-stripe-customer.flow", () => ({
  ensureStripeCustomerFlow: m.ensureStripeCustomerFlow,
}));
vi.mock("./prepare-checkout", () => ({ prepareCheckout: m.prepareCheckout }));
vi.mock("@/features/payments/stripe/checkout", () => ({
  createCheckoutSession: m.createCheckoutSession,
  expireSessions: m.expireSessions,
}));
vi.mock("@/features/messaging/alerts", () => ({ alertTeam: m.alertTeam }));
vi.mock("@/features/payments/queries/payments.reads", () => ({
  getPayment: m.getPayment,
  getPaymentBySession: m.getPaymentBySession,
  getPaymentTripContext: m.getPaymentTripContext,
  listOtherPendingCheckouts: m.listOtherPendingCheckouts,
}));
vi.mock("@/features/payments/queries/payments.writes", () => ({
  attachSession: m.attachSession,
  closePayment: m.closePayment,
  lockPayment: m.lockPayment,
}));
vi.mock("@/features/trips/queries/trips.writes", () => ({
  lockTrip: m.lockTrip,
  deleteHiddenTrip: m.deleteHiddenTrip,
}));
vi.mock("@/features/trips/queries/trips.reads", () => ({ getTrip: m.getTrip }));
vi.mock("@/features/trips/queries/trip-boats.writes", () => ({ lockTripBoats: m.lockTripBoats }));
vi.mock("@/features/availability/use-cases/revert-checkout-hold", () => ({
  revertCheckoutHold: m.revertCheckoutHold,
}));
vi.mock("@/features/availability/use-cases/hold-trip-dates", () => ({
  holdTripDates: m.holdTripDates,
}));
vi.mock("./expire-checkout-sessions.flow", () => ({
  expireCheckoutSessionsFlow: m.expireCheckoutSessionsFlow,
}));

const { startInstantBookFlow } = await import("./start-instant-book.flow");
const { startCheckoutFlow } = await import("./start-checkout.flow");
const { attachCheckoutSession } = await import("./attach-checkout-session");
const { expireCheckout } = await import("./expire-checkout");
const { AccessDenied, SlotTakenError } = await import("@/shared/lib/errors");

const NOW = m.NOW;
const MIN = 60_000;
const guest: Actor = { kind: "GUEST", userId: "u1" };

function ctxAs(actor: Actor): Ctx {
  return { tx: {} as Ctx["tx"], actor, now: NOW, after: (e) => void m.effects.push(e) };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.effects.length = 0;
  m.createInstantBookTrip.mockResolvedValue({
    tripId: "trip1",
    paymentId: "pay1",
    amountCents: 50_000,
  });
  m.ensureStripeCustomerFlow.mockResolvedValue("cus_1");
  m.getPaymentTripContext.mockResolvedValue({
    tripId: "trip1",
    tripRef: "KOS-1042",
    depositBps: 5000,
    timezone: "America/New_York",
    boats: [],
    customer: { id: "c1", name: "Ana" },
  });
  m.getPayment.mockResolvedValue({ id: "pay1", tripId: "trip1" });
  m.lockPayment.mockResolvedValue({
    id: "pay1",
    tripId: "trip1",
    state: "PENDING",
    stripeCheckoutSessionId: null,
  });
  m.lockTrip.mockResolvedValue({ id: "trip1", stage: "QUOTED", hiddenUntilPaid: true });
  m.listOtherPendingCheckouts.mockResolvedValue([]);
  m.getTrip.mockResolvedValue({ id: "trip1" });
  m.deleteHiddenTrip.mockResolvedValue(true);
  m.closePayment.mockResolvedValue({ changed: true });
  m.holdTripDates.mockResolvedValue({ importClashes: [] });
});

const instantBook = { option: "DEPOSIT" } as Parameters<typeof startInstantBookFlow>[0];

describe("clean-up after Stripe fails (real deleteAbandonedInstantBook)", () => {
  it("only the checkout clean-up may delete a hidden trip, never the guest", async () => {
    await expect(expireCheckout(ctxAs(guest), { paymentId: "pay1" })).rejects.toBeInstanceOf(
      AccessDenied
    );
  });

  it("deletes the hidden Instant Book trip at once when the Stripe customer fails", async () => {
    m.ensureStripeCustomerFlow.mockRejectedValue(new Error("Stripe is down"));
    await expect(startInstantBookFlow(instantBook, guest)).rejects.toThrow("Stripe is down");
    expect(m.closePayment).toHaveBeenCalledWith(expect.anything(), "pay1", "CANCELLED");
    expect(m.deleteHiddenTrip).toHaveBeenCalledWith(expect.anything(), "trip1");
  });

  it("deletes the hidden Instant Book trip at once when the session fails", async () => {
    m.createCheckoutSession.mockRejectedValue(new Error("Stripe is down"));
    await expect(startInstantBookFlow(instantBook, guest)).rejects.toThrow("Stripe is down");
    expect(m.deleteHiddenTrip).toHaveBeenCalledWith(expect.anything(), "trip1");
    expect(m.attachSession).not.toHaveBeenCalled();
  });
});

describe("startCheckoutFlow, when the checkout doesn't open", () => {
  it("says why, not that the Instant Book trip it cleared doesn't exist", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    m.prepareCheckout.mockResolvedValue({
      paymentId: "pay1",
      tripId: "trip1",
      reuseUrl: null,
      expireSessionIds: [],
    });
    m.createCheckoutSession.mockRejectedValue(new Error("Stripe is down"));
    m.deleteHiddenTrip.mockImplementation(async () => {
      m.lockTrip.mockRejectedValue(new AccessDenied("That trip doesn't exist.", 404));
      return true;
    });
    const pay = startCheckoutFlow({ tripId: "trip1", option: "FULL", terms: null }, guest);
    await expect(pay).rejects.toThrow("Stripe is down");
    expect(m.deleteHiddenTrip).toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("Couldn't ask trip trip1's code again"),
      expect.any(AccessDenied)
    );
    log.mockRestore();
  });
});

describe("attachCheckoutSession", () => {
  const session = {
    paymentId: "pay1",
    sessionId: "cs_1",
    url: "https://checkout.stripe.com/c/1",
    expiresAt: new Date(NOW.getTime() + 31 * MIN),
  };

  it("stores the session and runs the quote's hold to its expiry + 5 minutes", async () => {
    m.lockTrip.mockResolvedValue({ id: "trip1", stage: "QUOTED", hiddenUntilPaid: false });
    await attachCheckoutSession(ctxAs(guest), session);
    expect(m.attachSession).toHaveBeenCalledWith(expect.anything(), "pay1", {
      sessionId: "cs_1",
      url: session.url,
      expiresAt: session.expiresAt,
    });
    expect(m.holdTripDates).toHaveBeenCalledWith(expect.anything(), {
      tripId: "trip1",
      kind: "CHECKOUT_HOLD",
      expiresAt: new Date(NOW.getTime() + 36 * MIN),
      imports: "skip",
    });
    expect(m.closePayment).not.toHaveBeenCalled();
    expect(m.effects).toHaveLength(0);
  });

  it("cancels the payment and expires the session when the dates were taken meanwhile", async () => {
    m.holdTripDates.mockRejectedValue(new SlotTakenError([]));
    await attachCheckoutSession(ctxAs(guest), session);
    expect(m.closePayment).toHaveBeenCalledWith(expect.anything(), "pay1", "CANCELLED");
    await Promise.all(m.effects.map((e) => e()));
    expect(m.expireCheckoutSessionsFlow).toHaveBeenCalledWith(["cs_1"]);
  });

  it("holds nothing for a booked trip's balance", async () => {
    m.lockTrip.mockResolvedValue({ id: "trip1", stage: "RESERVED", hiddenUntilPaid: false });
    await attachCheckoutSession(ctxAs(guest), session);
    expect(m.holdTripDates).not.toHaveBeenCalled();
    expect(m.effects).toHaveLength(0);
  });

  it("holds nothing for a session that has already ended (found later by its metadata)", async () => {
    await attachCheckoutSession(ctxAs({ kind: "STRIPE", eventId: null }), {
      ...session,
      expiresAt: new Date(NOW.getTime() - 10 * MIN),
    });
    expect(m.attachSession).toHaveBeenCalled();
    expect(m.holdTripDates).not.toHaveBeenCalled();
  });

  it("stores, then expires, the session of a payment cancelled in between", async () => {
    m.lockPayment.mockResolvedValue({
      id: "pay1",
      tripId: "trip1",
      state: "CANCELLED",
      stripeCheckoutSessionId: null,
    });
    await attachCheckoutSession(ctxAs(guest), session);
    expect(m.attachSession).toHaveBeenCalled();
    expect(m.holdTripDates).not.toHaveBeenCalled();
    await Promise.all(m.effects.map((e) => e()));
    expect(m.expireCheckoutSessionsFlow).toHaveBeenCalledWith(["cs_1"]);
  });
});
