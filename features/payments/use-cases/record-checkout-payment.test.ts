import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/shared/lib/use-case";
import type { PaymentRow, StripeFacts } from "../payment.types";

const m = vi.hoisted(() => ({
  getPayment: vi.fn(),
  getPaymentTripContext: vi.fn(),
  lockPayment: vi.fn(),
  settleStripePayment: vi.fn(),
  cancelOpenCheckouts: vi.fn(),
  closePayment: vi.fn(),
  lockTrip: vi.fn(),
  updateTrip: vi.fn(),
  lockTripBoats: vi.fn(),
  reserveIfPaid: vi.fn(),
  moneyNow: vi.fn(),
  holdTripDates: vi.fn(),
  releaseTripDates: vi.fn(),
  getTripHold: vi.fn(),
  logEvent: vi.fn(),
  alertTeam: vi.fn(),
  splitGuestPaymentFlow: vi.fn(),
  sendReceiptFlow: vi.fn(),
  sendPaymentClearingFlow: vi.fn(),
  sendPaymentFailedFlow: vi.fn(),
  syncRefundsFlow: vi.fn(),
  expireCheckoutSessionsFlow: vi.fn(),
  getSpentCode: vi.fn(),
}));

vi.mock("@/features/offers/queries/offers.reads", () => ({ getSpentCode: m.getSpentCode }));
vi.mock("@/shared/lib/use-case", () => ({
  trySavepoint: async (ctx: Ctx, work: (sp: Ctx) => Promise<unknown>) => {
    try {
      return { ok: true, value: await work(ctx) };
    } catch (error) {
      return { ok: false, error };
    }
  },
}));
vi.mock("@/features/payments/queries/payments.reads", () => ({
  getPayment: m.getPayment,
  getPaymentTripContext: m.getPaymentTripContext,
}));
vi.mock("@/features/payments/queries/payments.writes", () => ({
  lockPayment: m.lockPayment,
  settleStripePayment: m.settleStripePayment,
  cancelOpenCheckouts: m.cancelOpenCheckouts,
  closePayment: m.closePayment,
}));
vi.mock("@/features/trips/queries/trips.writes", () => ({
  lockTrip: m.lockTrip,
  updateTrip: m.updateTrip,
}));
vi.mock("@/features/trips/queries/trip-boats.writes", () => ({ lockTripBoats: m.lockTripBoats }));
vi.mock("@/features/trips/use-cases/reserve-if-paid", () => ({ reserveIfPaid: m.reserveIfPaid }));
vi.mock("@/features/trips/use-cases/trip-helpers", () => ({ moneyNow: m.moneyNow }));
vi.mock("@/features/availability/use-cases/hold-trip-dates", () => ({
  holdTripDates: m.holdTripDates,
}));
vi.mock("@/features/availability/use-cases/release-trip-dates", () => ({
  releaseTripDates: m.releaseTripDates,
}));
vi.mock("@/features/availability/queries/busy-time.reads", () => ({ getTripHold: m.getTripHold }));
vi.mock("@/features/history/log", () => ({ logEvent: m.logEvent }));
vi.mock("@/features/messaging/alerts", () => ({ alertTeam: m.alertTeam }));
vi.mock("@/features/owner-payouts/use-cases/split-guest-payment.flow", () => ({
  splitGuestPaymentFlow: m.splitGuestPaymentFlow,
}));
vi.mock("./send-receipt.flow", () => ({ sendReceiptFlow: m.sendReceiptFlow }));
vi.mock("./payment-messages.flow", () => ({
  sendPaymentClearingFlow: m.sendPaymentClearingFlow,
  sendPaymentFailedFlow: m.sendPaymentFailedFlow,
}));
vi.mock("./sync-refunds.flow", () => ({ syncRefundsFlow: m.syncRefundsFlow }));
vi.mock("./expire-checkout-sessions.flow", () => ({
  expireCheckoutSessionsFlow: m.expireCheckoutSessionsFlow,
}));

const { recordCheckoutPayment } = await import("./record-checkout-payment");
const { SlotTakenError } = await import("@/shared/lib/errors");

const NOW = new Date("2026-10-22T15:00:00Z");
const OPENED = new Date("2026-10-14T15:00:00Z");

function payment(p: Partial<PaymentRow> = {}): PaymentRow {
  return {
    id: "pay1",
    tripId: "trip1",
    amountCents: 50_000,
    state: "PENDING",
    method: null,
    checkoutOption: "DEPOSIT",
    stripeCheckoutSessionId: "cs_1",
    stripeCheckoutUrl: "https://checkout.stripe.com/c/1",
    checkoutExpiresAt: new Date("2026-10-14T15:30:00Z"),
    stripePaymentIntentId: null,
    stripeChargeId: null,
    stripeCustomerId: "cus_1",
    stripeMethodType: null,
    stripeFeeCents: null,
    reference: null,
    note: null,
    idempotencyKey: null,
    recordedByUserId: null,
    receivedAt: null,
    createdAt: OPENED,
    updatedAt: OPENED,
    ...p,
  };
}

const paid: StripeFacts = {
  outcome: "paid",
  amountCents: 50_000,
  paymentIntentId: "pi_1",
  chargeId: "ch_1",
  stripeFeeCents: 1_480,
  method: "CARD",
  stripeMethodType: "card",
  receivedAt: null,
};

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
  m.getPayment.mockResolvedValue(payment());
  m.lockPayment.mockResolvedValue(payment());
  m.lockTrip.mockResolvedValue({ id: "trip1", stage: "QUOTED", hiddenUntilPaid: false });
  m.getPaymentTripContext.mockResolvedValue({
    tripRef: "KOS-1042",
    customer: { id: "cust1", name: "Ana" },
  });
  m.settleStripePayment.mockResolvedValue({ changed: true });
  m.reserveIfPaid.mockResolvedValue("reserved");
  m.moneyNow.mockResolvedValue({ money: { refundDueCents: 0, balanceCents: 104_000 } });
  m.cancelOpenCheckouts.mockResolvedValue([]);
  m.closePayment.mockResolvedValue({ changed: true });
  m.getSpentCode.mockResolvedValue(null);
});

describe("recordCheckoutPayment", () => {
  it("records nothing and queues nothing for a payment that already succeeded", async () => {
    m.lockPayment.mockResolvedValue(payment({ state: "SUCCEEDED" }));
    const { ctx, effects } = harness();
    const out = await recordCheckoutPayment(ctx, { paymentId: "pay1", facts: paid });
    expect(out).toEqual({ kind: "already", tripId: "trip1", paymentId: "pay1" });
    expect(m.settleStripePayment).not.toHaveBeenCalled();
    expect(effects).toHaveLength(0);
  });

  it("locks the trip, its boats, then the payment", async () => {
    const { ctx } = harness();
    await recordCheckoutPayment(ctx, { paymentId: "pay1", facts: paid });
    const order = [m.lockTrip, m.lockTripBoats, m.lockPayment].map(
      (f) => f.mock.invocationCallOrder[0]
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("settles a paid checkout and judges the reserve on the day it was opened", async () => {
    const { ctx, effects, run } = harness();
    const out = await recordCheckoutPayment(ctx, { paymentId: "pay1", facts: paid });
    expect(out).toEqual({
      kind: "recorded",
      tripId: "trip1",
      paymentId: "pay1",
      reserve: "reserved",
    });
    // No receivedAt from Stripe: the clock stands in.
    expect(m.settleStripePayment).toHaveBeenCalledWith(ctx.tx, "pay1", {
      ...paid,
      receivedAt: NOW,
    });
    expect(m.reserveIfPaid).toHaveBeenCalledWith(ctx, {
      tripId: "trip1",
      via: "payment",
      asOf: OPENED,
    });
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ type: "payment.received" })
    );
    expect(effects).toHaveLength(4); // receipt, alert, owner split, refund catch-up
    await run();
    expect(m.sendReceiptFlow).toHaveBeenCalledWith({ paymentId: "pay1" });
    expect(m.splitGuestPaymentFlow).toHaveBeenCalledWith("pay1");
    expect(m.syncRefundsFlow).toHaveBeenCalledWith("pi_1");
    expect(m.alertTeam).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeKey: "team:payment_received:pay1" })
    );
  });

  it("queues nothing when another call settled it first", async () => {
    m.settleStripePayment.mockResolvedValue({ changed: false });
    const { ctx, effects } = harness();
    const out = await recordCheckoutPayment(ctx, { paymentId: "pay1", facts: paid });
    expect(out.kind).toBe("already");
    expect(m.reserveIfPaid).not.toHaveBeenCalled();
    expect(effects).toHaveLength(0);
  });

  it("records money on a cancelled trip and raises it", async () => {
    m.lockTrip.mockResolvedValue({ id: "trip1", stage: "CANCELLED", hiddenUntilPaid: false });
    m.reserveIfPaid.mockResolvedValue("not_open");
    const { ctx, run } = harness();
    const out = await recordCheckoutPayment(ctx, { paymentId: "pay1", facts: paid });
    expect(out).toMatchObject({ kind: "recorded", reserve: "not_open" });
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ type: "payment.on_closed_trip" })
    );
    await run();
    expect(m.alertTeam).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "payment_on_closed_trip" })
    );
  });

  const OVERPAID =
    "This trip is now paid more than its total. Refund the extra from the trip page.";

  it("tells the team when the payment takes the trip past its total", async () => {
    // KOS-1054: staff took the balance by hand while this bank payment was clearing.
    m.moneyNow.mockResolvedValue({ money: { refundDueCents: 50_000 } });
    m.reserveIfPaid.mockResolvedValue("unchanged");
    const { ctx, run } = harness();
    await recordCheckoutPayment(ctx, { paymentId: "pay1", facts: paid });
    // The trip's money is read once this payment and the reserve are in.
    expect(m.moneyNow.mock.invocationCallOrder[0]).toBeGreaterThan(
      m.reserveIfPaid.mock.invocationCallOrder[0]
    );
    expect(m.moneyNow).toHaveBeenCalledWith(ctx, "trip1");
    await run();
    const alert = m.alertTeam.mock.calls[0][0];
    expect(alert).toMatchObject({ kind: "payment_received", note: OVERPAID });
    // No amounts in a team alert: it says where the figures are.
    expect(JSON.stringify(alert)).not.toContain("$");
  });

  it("says nothing of it on a trip paid up to its total", async () => {
    const { ctx, run } = harness();
    await recordCheckoutPayment(ctx, { paymentId: "pay1", facts: paid });
    await run();
    expect(m.alertTeam.mock.calls[0][0].note).toBeUndefined();
  });

  it("adds it to the other notes, never in their place", async () => {
    m.moneyNow.mockResolvedValue({ money: { refundDueCents: 50_000 } });
    m.reserveIfPaid.mockResolvedValue("slot_taken");
    m.getSpentCode.mockResolvedValue({
      code: "HOLIDAY",
      reason: "ALREADY_USED",
      tripRef: "KOS-1040",
    });
    const { ctx, run } = harness();
    await recordCheckoutPayment(ctx, { paymentId: "pay1", facts: paid });
    await run();
    expect(m.alertTeam.mock.calls[0][0].note).toBe(
      [
        "The money is captured, but the dates were taken first. Resolve it on the trip page and refund if needed.",
        OVERPAID,
        "This guest already used HOLIDAY on KOS-1040.",
      ].join(" ")
    );
  });

  it("keeps a payment whose code was used up meanwhile, and leaves staff a note", async () => {
    const spent = { code: "HOLIDAY", reason: "ALREADY_USED", tripRef: "KOS-1040" };
    m.getSpentCode.mockResolvedValue(spent);
    for (const facts of [paid, { ...paid, outcome: "processing", method: "BANK_DEBIT" } as const]) {
      vi.clearAllMocks();
      const { ctx, run } = harness();
      const out = await recordCheckoutPayment(ctx, { paymentId: "pay1", facts });
      expect(out.kind).toBe("recorded");
      const note = "This guest already used HOLIDAY on KOS-1040.";
      expect(m.logEvent).toHaveBeenCalledWith(
        ctx,
        expect.objectContaining({ tripId: "trip1", type: "note.added", summary: note })
      );
      await run();
      expect(m.alertTeam.mock.calls[0][0].note).toContain(note);
    }
  });

  it("makes a paid Instant Book trip visible", async () => {
    m.lockTrip.mockResolvedValue({ id: "trip1", stage: "QUOTED", hiddenUntilPaid: true });
    const { ctx } = harness();
    await recordCheckoutPayment(ctx, { paymentId: "pay1", facts: paid });
    expect(m.updateTrip).toHaveBeenCalledWith(ctx.tx, "trip1", { hiddenUntilPaid: false });
  });

  it("holds a Quoted trip's dates as PAYMENT_CLEARING while a debit clears", async () => {
    const { ctx, effects, run } = harness();
    const facts: StripeFacts = {
      ...paid,
      outcome: "processing",
      method: "BANK_DEBIT",
      stripeFeeCents: null,
    };
    const out = await recordCheckoutPayment(ctx, { paymentId: "pay1", facts });
    expect(out).toEqual({
      kind: "recorded",
      tripId: "trip1",
      paymentId: "pay1",
      reserve: "clearing",
    });
    expect(m.holdTripDates).toHaveBeenCalledWith(ctx, {
      tripId: "trip1",
      kind: "PAYMENT_CLEARING",
      expiresAt: null,
      imports: "skip",
    });
    expect(m.reserveIfPaid).not.toHaveBeenCalled();
    expect(effects).toHaveLength(2);
    await run();
    expect(m.sendPaymentClearingFlow).toHaveBeenCalledWith({ paymentId: "pay1" });
  });

  it("still records a clearing debit when its dates were taken", async () => {
    m.holdTripDates.mockRejectedValue(new SlotTakenError([]));
    const { ctx } = harness();
    const facts: StripeFacts = { ...paid, outcome: "processing", method: "BANK_DEBIT" };
    const out = await recordCheckoutPayment(ctx, { paymentId: "pay1", facts });
    expect(out).toMatchObject({ kind: "recorded", reserve: "clearing" });
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ type: "trip.slot_taken" })
    );
  });

  it("doesn't touch a booked trip's TRIP row for a clearing balance", async () => {
    m.lockTrip.mockResolvedValue({ id: "trip1", stage: "RESERVED", hiddenUntilPaid: false });
    const { ctx } = harness();
    await recordCheckoutPayment(ctx, {
      paymentId: "pay1",
      facts: { ...paid, outcome: "processing", method: "BANK_DEBIT" },
    });
    expect(m.holdTripDates).not.toHaveBeenCalled();
  });

  it("sends a bounced debit to the failure path", async () => {
    m.lockPayment.mockResolvedValue(payment({ state: "PROCESSING" }));
    m.getTripHold.mockResolvedValue({ kind: "PAYMENT_CLEARING", expiresAt: null });
    const { ctx, run } = harness();
    const out = await recordCheckoutPayment(ctx, {
      paymentId: "pay1",
      facts: { ...paid, outcome: "failed", method: "BANK_DEBIT" },
    });
    expect(out).toEqual({ kind: "failed", tripId: "trip1", paymentId: "pay1" });
    expect(m.closePayment).toHaveBeenCalledWith(ctx.tx, "pay1", "FAILED");
    expect(m.releaseTripDates).toHaveBeenCalledWith(ctx, { tripId: "trip1" });
    await run();
    expect(m.sendPaymentFailedFlow).toHaveBeenCalledWith({ paymentId: "pay1" });
  });
});
