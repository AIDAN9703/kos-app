import type Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/shared/lib/use-case";
import type { TripMoneyFacts } from "@/shared/money";

const m = vi.hoisted(() => ({
  getPayment: vi.fn(),
  getPaymentByIntent: vi.fn(),
  getPaymentTripContext: vi.fn(),
  getRefund: vi.fn(),
  getRefundCreditCents: vi.fn(),
  lockPayment: vi.fn(),
  insertRefund: vi.fn(),
  setRefundCredit: vi.fn(),
  updateRefund: vi.fn(),
  upsertStripeRefund: vi.fn(),
  cancelOpenCheckouts: vi.fn(),
  lockTrip: vi.fn(),
  loadTripMoneyFacts: vi.fn(),
  logEvent: vi.fn(),
  alertTeam: vi.fn(),
  sendRefundIssuedFlow: vi.fn(),
  expireCheckoutSessionsFlow: vi.fn(),
}));
vi.mock("@/features/payments/queries/payments.reads", () => ({
  getPayment: m.getPayment,
  getPaymentByIntent: m.getPaymentByIntent,
  getPaymentTripContext: m.getPaymentTripContext,
  getRefund: m.getRefund,
  getRefundCreditCents: m.getRefundCreditCents,
}));
vi.mock("@/features/payments/queries/payments.writes", () => ({
  lockPayment: m.lockPayment,
  insertRefund: m.insertRefund,
  setRefundCredit: m.setRefundCredit,
  updateRefund: m.updateRefund,
  upsertStripeRefund: m.upsertStripeRefund,
  cancelOpenCheckouts: m.cancelOpenCheckouts,
}));
vi.mock("@/features/trips/queries/trips.writes", () => ({ lockTrip: m.lockTrip }));
vi.mock("@/features/trips/queries/trip-money.reads", () => ({
  loadTripMoneyFacts: m.loadTripMoneyFacts,
}));
vi.mock("@/features/history/log", () => ({ logEvent: m.logEvent }));
vi.mock("@/features/messaging/alerts", () => ({ alertTeam: m.alertTeam }));
vi.mock("./payment-messages.flow", () => ({ sendRefundIssuedFlow: m.sendRefundIssuedFlow }));
vi.mock("./expire-checkout-sessions.flow", () => ({
  expireCheckoutSessionsFlow: m.expireCheckoutSessionsFlow,
}));

const { prepareRefund } = await import("./prepare-refund");
const { applyRefundList } = await import("./apply-refund-list");
const { classifyRefund } = await import("./classify-refund");
const { recordRefundResult } = await import("./record-refund-result");
const { RuleError, AccessDenied } = await import("@/shared/lib/errors");

const NOW = new Date("2026-10-22T15:00:00Z");
const staff: Ctx["actor"] = { kind: "STAFF", userId: "staff1", roles: ["admin", "superadmin"] };
const admin: Ctx["actor"] = { kind: "STAFF", userId: "admin1", roles: ["admin"] };
const broker: Ctx["actor"] = { kind: "STAFF", userId: "broker1", roles: ["broker"] };

function harness(actor: Ctx["actor"] = staff) {
  const effects: (() => Promise<unknown>)[] = [];
  const ctx: Ctx = { tx: {} as Ctx["tx"], actor, now: NOW, after: (e) => void effects.push(e) };
  return { ctx, effects, run: async () => Promise.all(effects.map((e) => e())) };
}

/** A $1,000 trip, paid $1,200 by card (so $200 overpaid). */
function facts(p: Partial<TripMoneyFacts> = {}): TripMoneyFacts {
  return {
    tripId: "trip1",
    stage: "RESERVED",
    serviceFeeBps: 0,
    closedAt: null,
    lines: [
      {
        kind: "CHARTER",
        amountCents: 100_000,
        tripBoatId: "tb1",
        kosCostCents: null,
        refundId: null,
      },
    ],
    payments: [
      {
        id: "pay1",
        amountCents: 120_000,
        state: "SUCCEEDED",
        method: "CARD",
        receivedAt: NOW,
        stripeFeeCents: 0,
      },
    ],
    refunds: [],
    disputes: [],
    boats: [],
    costs: [],
    commissions: [],
    schedule: {
      depositBps: 5000,
      balanceDueDays: 7,
      balanceDueOn: null,
      firstStartLocalDate: null,
      payLater: false,
    },
    ...p,
  };
}

const cardPayment = {
  id: "pay1",
  tripId: "trip1",
  amountCents: 120_000,
  state: "SUCCEEDED",
  method: "CARD",
  stripePaymentIntentId: "pi_1",
};

beforeEach(() => {
  vi.clearAllMocks();
  m.getPayment.mockResolvedValue(cardPayment);
  m.getPaymentByIntent.mockResolvedValue(cardPayment);
  m.lockPayment.mockResolvedValue(cardPayment);
  m.lockTrip.mockResolvedValue({ id: "trip1", stage: "RESERVED" });
  m.loadTripMoneyFacts.mockResolvedValue(new Map([["trip1", facts()]]));
  m.insertRefund.mockResolvedValue({ id: "ref1", created: true });
  m.cancelOpenCheckouts.mockResolvedValue([]);
  m.getPaymentTripContext.mockResolvedValue({
    tripRef: "KOS-1042",
    customer: { id: "c1", name: "Ana" },
  });
  m.getRefundCreditCents.mockResolvedValue(0);
});

/** The facts' row for a refund of the whole $1,200 that went through. */
function fullRefund(id: string): TripMoneyFacts["refunds"][number] {
  return {
    id,
    paymentId: "pay1",
    kind: "REFUND",
    amountCents: 120_000,
    status: "SUCCEEDED",
    refundedAt: NOW,
    createdAt: NOW,
  };
}

const refundInput = {
  paymentId: "pay1",
  amountCents: 30_000,
  reason: "GOODWILL" as const,
  creditCents: 10_000,
  notifyGuest: true,
  idempotencyKey: "k1",
};

describe("prepareRefund", () => {
  it("needs payment:refund: a super admin's, not an admin's or a broker's", async () => {
    for (const actor of [broker, admin]) {
      const { ctx } = harness(actor);
      await expect(prepareRefund(ctx, refundInput)).rejects.toBeInstanceOf(AccessDenied);
    }
  });

  it("inserts a PENDING Stripe refund with its credit line, and leaves the email to Stripe's answer", async () => {
    const { ctx, effects } = harness();
    const out = await prepareRefund(ctx, refundInput);
    expect(out).toEqual({ refundId: "ref1", stripe: { paymentIntentId: "pi_1" } });
    expect(m.insertRefund).toHaveBeenCalledWith(
      ctx.tx,
      expect.objectContaining({ status: "PENDING", refundedAt: null, decidedByUserId: "staff1" })
    );
    expect(m.setRefundCredit).toHaveBeenCalledWith(ctx.tx, {
      tripId: "trip1",
      refundId: "ref1",
      creditCents: 10_000,
    });
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ type: "refund.issued" })
    );
    expect(effects).toHaveLength(0);
  });

  it("records a manual refund as done, and emails the guest after commit", async () => {
    const zelle = { ...cardPayment, method: "ZELLE", stripePaymentIntentId: null };
    m.lockPayment.mockResolvedValue(zelle);
    m.loadTripMoneyFacts.mockResolvedValue(
      new Map([["trip1", facts({ payments: [{ ...facts().payments[0], method: "ZELLE" }] })]])
    );
    const { ctx, run } = harness();
    const out = await prepareRefund(ctx, refundInput);
    expect(out.stripe).toBeNull();
    expect(m.insertRefund).toHaveBeenCalledWith(
      ctx.tx,
      expect.objectContaining({ status: "SUCCEEDED", refundedAt: NOW })
    );
    await run();
    expect(m.sendRefundIssuedFlow).toHaveBeenCalledWith({ refundId: "ref1" });
  });

  it("refuses a card payment with no Stripe intent rather than refund it on paper", async () => {
    m.lockPayment.mockResolvedValue({ ...cardPayment, stripePaymentIntentId: null });
    const { ctx } = harness();
    const error = await prepareRefund(ctx, refundInput).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RuleError);
    expect((error as InstanceType<typeof RuleError>).violations[0].code).toBe("NO_STRIPE_LINK");
    expect(m.insertRefund).not.toHaveBeenCalled();
  });

  it("alerts the team once when a manual refund gives back everything on a trip still on", async () => {
    const zelle = { ...cardPayment, method: "ZELLE", stripePaymentIntentId: null };
    const zelleFacts = facts({ payments: [{ ...facts().payments[0], method: "ZELLE" }] });
    m.lockPayment.mockResolvedValue(zelle);
    m.loadTripMoneyFacts
      .mockResolvedValueOnce(new Map([["trip1", zelleFacts]]))
      .mockResolvedValueOnce(
        new Map([["trip1", { ...zelleFacts, refunds: [fullRefund("ref1")] }]])
      );
    const { ctx, run } = harness();
    await prepareRefund(ctx, { ...refundInput, amountCents: 120_000, creditCents: 0 });
    await run();
    expect(m.alertTeam).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "fully_refunded", dedupeKey: "team:fully_refunded:trip1" })
    );
  });

  it("refuses more than is left to refund (live refunds count)", async () => {
    m.loadTripMoneyFacts.mockResolvedValue(
      new Map([
        [
          "trip1",
          facts({
            refunds: [
              {
                id: "r0",
                paymentId: "pay1",
                kind: "REFUND",
                amountCents: 100_000,
                status: "PENDING",
                refundedAt: null,
                createdAt: NOW,
              },
            ],
          }),
        ],
      ])
    );
    const { ctx } = harness();
    await expect(prepareRefund(ctx, refundInput)).rejects.toBeInstanceOf(RuleError);
    expect(m.setRefundCredit).not.toHaveBeenCalled();
  });

  it("refuses a credit larger than the refund", async () => {
    const { ctx } = harness();
    await expect(
      prepareRefund(ctx, { ...refundInput, creditCents: 30_001 })
    ).rejects.toBeInstanceOf(RuleError);
  });

  it("returns the first refund for a double click, without checking again", async () => {
    m.insertRefund.mockResolvedValue({ id: "ref1", created: false });
    m.getRefund.mockResolvedValue({ id: "ref1", status: "PENDING", stripeRefundId: null });
    m.loadTripMoneyFacts.mockResolvedValue(new Map([["trip1", facts({ payments: [] })]]));
    const { ctx } = harness();
    const out = await prepareRefund(ctx, refundInput);
    expect(out).toEqual({ refundId: "ref1", stripe: { paymentIntentId: "pi_1" } });
    expect(m.logEvent).not.toHaveBeenCalled();
  });
});

function stripeRefund(p: Partial<Stripe.Refund>): Stripe.Refund {
  return {
    id: "re_1",
    amount: 30_000,
    status: "succeeded",
    created: 1_760_000_000,
    metadata: {},
    ...p,
  } as Stripe.Refund;
}

describe("applyRefundList", () => {
  it("adds a Dashboard refund needing review, with the credit after the overpayment", async () => {
    m.upsertStripeRefund.mockResolvedValue({
      id: "ref9",
      created: true,
      statusChanged: true,
      live: true,
      previousStatus: null,
    });
    const { ctx, run } = harness({ kind: "STRIPE", eventId: null });
    await applyRefundList(ctx, { paymentIntentId: "pi_1", refunds: [stripeRefund({})] });
    // $300 back on a trip overpaid by $200: only $100 lowers the price (rule 9.1).
    expect(m.setRefundCredit).toHaveBeenCalledWith(ctx.tx, {
      tripId: "trip1",
      refundId: "ref9",
      creditCents: 10_000,
    });
    await run();
    expect(m.alertTeam).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeKey: "team:refund_review:ref9" })
    );
  });

  it("matches our own refund by its metadata and changes nothing when nothing moved", async () => {
    m.upsertStripeRefund.mockResolvedValue({
      id: "ref1",
      created: false,
      statusChanged: false,
      live: true,
      previousStatus: "SUCCEEDED",
    });
    const { ctx } = harness({ kind: "STRIPE", eventId: null });
    const out = await applyRefundList(ctx, {
      paymentIntentId: "pi_1",
      refunds: [stripeRefund({ metadata: { refund_id: "ref1" } })],
    });
    expect(m.upsertStripeRefund).toHaveBeenCalledWith(
      ctx.tx,
      expect.objectContaining({ refundRowId: "ref1" })
    );
    expect(out.fullyRefundedAndStillOn).toBe(false);
    expect(m.logEvent).not.toHaveBeenCalled();
  });

  it("takes the credit line off a refund that failed", async () => {
    m.upsertStripeRefund.mockResolvedValue({
      id: "ref1",
      created: false,
      statusChanged: true,
      live: false,
      previousStatus: "PENDING",
    });
    m.getRefund.mockResolvedValue({
      id: "ref1",
      paymentId: "pay1",
      amountCents: 30_000,
      status: "FAILED",
    });
    const { ctx } = harness({ kind: "STRIPE", eventId: null });
    await applyRefundList(ctx, {
      paymentIntentId: "pi_1",
      refunds: [stripeRefund({ status: "failed" })],
    });
    expect(m.setRefundCredit).toHaveBeenCalledWith(ctx.tx, {
      tripId: "trip1",
      refundId: "ref1",
      creditCents: 0,
    });
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ type: "refund.failed", before: { status: "PENDING" } })
    );
  });

  it("reports a trip still on once everything paid went back", async () => {
    m.upsertStripeRefund.mockResolvedValue({
      id: "ref9",
      created: true,
      statusChanged: true,
      live: true,
      previousStatus: null,
    });
    m.loadTripMoneyFacts
      .mockResolvedValueOnce(new Map([["trip1", facts()]]))
      .mockResolvedValueOnce(new Map([["trip1", facts({ refunds: [fullRefund("ref9")] })]]));
    const { ctx, run } = harness({ kind: "STRIPE", eventId: null });
    const out = await applyRefundList(ctx, {
      paymentIntentId: "pi_1",
      refunds: [stripeRefund({ amount: 120_000 })],
    });
    expect(out.fullyRefundedAndStillOn).toBe(true);
    await run();
    expect(m.alertTeam).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "fully_refunded", dedupeKey: "team:fully_refunded:trip1" })
    );
  });

  it("doesn't call a full refund on a cancelled trip one to alert", async () => {
    m.lockTrip.mockResolvedValue({ id: "trip1", stage: "CANCELLED" });
    m.upsertStripeRefund.mockResolvedValue({
      id: "ref9",
      created: true,
      statusChanged: true,
      live: true,
      previousStatus: null,
    });
    m.loadTripMoneyFacts
      .mockResolvedValueOnce(new Map([["trip1", facts()]]))
      .mockResolvedValueOnce(new Map([["trip1", facts({ refunds: [fullRefund("ref9")] })]]));
    const { ctx, run } = harness({ kind: "STRIPE", eventId: null });
    const out = await applyRefundList(ctx, {
      paymentIntentId: "pi_1",
      refunds: [stripeRefund({ amount: 120_000 })],
    });
    expect(out.fullyRefundedAndStillOn).toBe(false);
    await run();
    expect(m.alertTeam).not.toHaveBeenCalledWith(
      expect.objectContaining({ kind: "fully_refunded" })
    );
  });

  it("ignores an intent that pays for nothing we know", async () => {
    m.getPaymentByIntent.mockResolvedValue(null);
    const { ctx } = harness({ kind: "STRIPE", eventId: null });
    expect(await applyRefundList(ctx, { paymentIntentId: "pi_x", refunds: [] })).toEqual({
      fullyRefundedAndStillOn: false,
    });
    expect(m.lockTrip).not.toHaveBeenCalled();
  });
});

describe("recordRefundResult", () => {
  it("fails the refund and drops its credit when Stripe refuses", async () => {
    m.getRefund.mockResolvedValue({
      id: "ref1",
      paymentId: "pay1",
      amountCents: 30_000,
      status: "PENDING",
    });
    const { ctx, run } = harness();
    await recordRefundResult(ctx, {
      refundId: "ref1",
      result: { failure: "charge_already_refunded" },
    });
    expect(m.updateRefund).toHaveBeenCalledWith(ctx.tx, "ref1", { status: "FAILED" });
    expect(m.setRefundCredit).toHaveBeenCalledWith(ctx.tx, {
      tripId: "trip1",
      refundId: "ref1",
      creditCents: 0,
    });
    await run();
    expect(m.alertTeam).toHaveBeenCalledWith(
      expect.objectContaining({ dedupeKey: "team:refund_failed:ref1" })
    );
  });

  it("stores Stripe's id and status, forward only", async () => {
    m.getRefund.mockResolvedValue({
      id: "ref1",
      paymentId: "pay1",
      amountCents: 30_000,
      status: "PENDING",
    });
    m.upsertStripeRefund.mockResolvedValue({
      id: "ref1",
      created: false,
      statusChanged: true,
      live: true,
      previousStatus: "PENDING",
    });
    const { ctx } = harness();
    await recordRefundResult(ctx, {
      refundId: "ref1",
      result: { id: "re_1", status: "SUCCEEDED" },
    });
    expect(m.upsertStripeRefund).toHaveBeenCalledWith(
      ctx.tx,
      expect.objectContaining({ stripeRefundId: "re_1", refundRowId: "ref1", status: "SUCCEEDED" })
    );
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ type: "refund.synced" })
    );
  });
});

describe("recordRefundResult and a full refund", () => {
  it("alerts the team when Stripe's answer gives back everything on a trip still on", async () => {
    m.getRefund.mockResolvedValue({
      id: "ref1",
      paymentId: "pay1",
      amountCents: 120_000,
      status: "PENDING",
    });
    m.upsertStripeRefund.mockResolvedValue({
      id: "ref1",
      created: false,
      statusChanged: true,
      live: true,
      previousStatus: "PENDING",
    });
    m.loadTripMoneyFacts
      .mockResolvedValueOnce(new Map([["trip1", facts()]]))
      .mockResolvedValueOnce(new Map([["trip1", facts({ refunds: [fullRefund("ref1")] })]]));
    const { ctx, run } = harness();
    await recordRefundResult(ctx, {
      refundId: "ref1",
      result: { id: "re_1", status: "SUCCEEDED" },
    });
    await run();
    expect(m.alertTeam).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "fully_refunded", dedupeKey: "team:fully_refunded:trip1" })
    );
  });

  it("says nothing while something paid is left", async () => {
    m.getRefund.mockResolvedValue({
      id: "ref1",
      paymentId: "pay1",
      amountCents: 30_000,
      status: "PENDING",
    });
    m.upsertStripeRefund.mockResolvedValue({
      id: "ref1",
      created: false,
      statusChanged: true,
      live: true,
      previousStatus: "PENDING",
    });
    const { ctx, run } = harness();
    await recordRefundResult(ctx, {
      refundId: "ref1",
      result: { id: "re_1", status: "SUCCEEDED" },
    });
    await run();
    expect(m.alertTeam).not.toHaveBeenCalled();
  });
});

describe("classifyRefund", () => {
  beforeEach(() => {
    m.getRefund.mockResolvedValue({
      id: "ref1",
      paymentId: "pay1",
      kind: "REFUND",
      amountCents: 30_000,
      status: "SUCCEEDED",
      reason: "OTHER",
      needsReview: true,
    });
  });

  it("sets the credit line, clears the review and logs the decision", async () => {
    m.getRefundCreditCents.mockResolvedValue(10_000);
    const { ctx } = harness();
    await classifyRefund(ctx, { refundId: "ref1", creditCents: 0, reason: "DUPLICATE" });
    expect(m.setRefundCredit).toHaveBeenCalledWith(ctx.tx, {
      tripId: "trip1",
      refundId: "ref1",
      creditCents: 0,
    });
    expect(m.updateRefund).toHaveBeenCalledWith(ctx.tx, "ref1", {
      needsReview: false,
      reason: "DUPLICATE",
      decidedByUserId: "staff1",
    });
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({
        type: "refund.credit_set",
        before: expect.objectContaining({ creditCents: 10_000 }),
      })
    );
    expect(m.cancelOpenCheckouts).toHaveBeenCalled();
  });

  it("refuses a credit above the refund", async () => {
    const { ctx } = harness();
    await expect(
      classifyRefund(ctx, { refundId: "ref1", creditCents: 30_001, reason: "OTHER" })
    ).rejects.toBeInstanceOf(RuleError);
  });

  it("refuses any credit on a refund that failed", async () => {
    m.getRefund.mockResolvedValue({
      id: "ref1",
      paymentId: "pay1",
      kind: "REFUND",
      amountCents: 30_000,
      status: "FAILED",
    });
    const { ctx } = harness();
    await expect(
      classifyRefund(ctx, { refundId: "ref1", creditCents: 1, reason: "OTHER" })
    ).rejects.toBeInstanceOf(RuleError);
  });
});
