import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/shared/lib/use-case";
import type { TripMoneyFacts } from "@/shared/money";
import type { PaymentRow } from "../payment.types";

const m = vi.hoisted(() => ({
  lockTrip: vi.fn(),
  recordTermsAccepted: vi.fn(),
  getPaymentTripContext: vi.fn(),
  listPaymentsForTrip: vi.fn(),
  closePayment: vi.fn(),
  insertPendingStripePayment: vi.fn(),
  loadTripMoneyFacts: vi.fn(),
  holdTripDates: vi.fn(),
  getTripHold: vi.fn(),
  logEvent: vi.fn(),
}));
// No Ask boat on these trips: the pay-after-yes gate has its own DB test.
vi.mock("@/features/trips/queries/owner-asks.reads", () => ({
  getTripOwnerAskFacts: vi.fn(async () => []),
}));
vi.mock("@/features/trips/queries/trips.writes", () => ({
  lockTrip: m.lockTrip,
  recordTermsAccepted: m.recordTermsAccepted,
}));
vi.mock("@/features/payments/queries/payments.reads", () => ({
  getPaymentTripContext: m.getPaymentTripContext,
  listPaymentsForTrip: m.listPaymentsForTrip,
}));
vi.mock("@/features/payments/queries/payments.writes", () => ({
  closePayment: m.closePayment,
  insertPendingStripePayment: m.insertPendingStripePayment,
}));
vi.mock("@/features/trips/queries/trip-money.reads", () => ({
  loadTripMoneyFacts: m.loadTripMoneyFacts,
}));
vi.mock("@/features/availability/use-cases/hold-trip-dates", () => ({
  holdTripDates: m.holdTripDates,
}));
vi.mock("@/features/availability/queries/busy-time.reads", () => ({ getTripHold: m.getTripHold }));
vi.mock("@/features/history/log", () => ({ logEvent: m.logEvent }));

const { prepareCheckout } = await import("./prepare-checkout");
const { ConflictError, RuleError, StageError } = await import("@/shared/lib/errors");

const NOW = new Date("2026-10-22T15:00:00Z");
const MIN = 60_000;

/** A $1,000 trip, 50% deposit, nothing paid, sailing in a month. */
function facts(stage: TripMoneyFacts["stage"] = "QUOTED"): TripMoneyFacts {
  return {
    tripId: "trip1",
    stage,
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
    payments: [],
    refunds: [],
    disputes: [],
    boats: [],
    costs: [],
    commissions: [],
    schedule: {
      depositBps: 5000,
      balanceDueDays: 7,
      balanceDueOn: null,
      firstStartLocalDate: "2026-11-21",
      payLater: false,
    },
  };
}

function pending(p: Partial<PaymentRow>): PaymentRow {
  return {
    id: "old",
    tripId: "trip1",
    amountCents: 50_000,
    state: "PENDING",
    method: null,
    checkoutOption: "DEPOSIT",
    stripeCheckoutSessionId: "cs_old",
    stripeCheckoutUrl: "https://checkout.stripe.com/c/old",
    checkoutExpiresAt: new Date(NOW.getTime() + 20 * MIN),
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
    createdAt: NOW,
    updatedAt: NOW,
    ...p,
  };
}

/** The locked trip; its guest agreed to the terms when they booked. */
function locked(stage: string, termsAcceptedAt: Date | null = NOW) {
  return { id: "trip1", stage, termsAcceptedAt };
}

const ctx: Ctx = {
  tx: {} as Ctx["tx"],
  actor: { kind: "GUEST", userId: "u1" },
  now: NOW,
  after: () => undefined,
};

beforeEach(() => {
  vi.clearAllMocks();
  m.lockTrip.mockResolvedValue(locked("QUOTED"));
  m.getPaymentTripContext.mockResolvedValue({
    tripId: "trip1",
    tripRef: "KOS-1042",
    stage: "QUOTED",
    hiddenUntilPaid: false,
    depositBps: 5000,
    timezone: "America/New_York",
    customer: {
      id: "cust1",
      name: "Ana",
      email: "ana@example.com",
      userId: "u1",
      stripeCustomerId: "cus_1",
    },
    boats: [{ name: "Azimut 55", startsAt: new Date("2026-11-21T14:00:00Z") }],
  });
  m.loadTripMoneyFacts.mockResolvedValue(new Map([["trip1", facts()]]));
  m.listPaymentsForTrip.mockResolvedValue([]);
  m.insertPendingStripePayment.mockResolvedValue({ id: "new" });
  m.getTripHold.mockResolvedValue({
    kind: "QUOTE_HOLD",
    expiresAt: new Date(NOW.getTime() + 10 * MIN),
  });
});

describe("prepareCheckout", () => {
  it("inserts a PENDING deposit for the money module's amount and holds the dates", async () => {
    const prep = await prepareCheckout(ctx, { tripId: "trip1", option: "DEPOSIT", terms: null });
    expect(m.insertPendingStripePayment).toHaveBeenCalledWith(ctx.tx, {
      tripId: "trip1",
      amountCents: 50_000,
      option: "DEPOSIT",
      stripeCustomerId: "cus_1",
      createdAt: NOW,
    });
    expect(prep).toMatchObject({
      paymentId: "new",
      reuseUrl: null,
      amountCents: 50_000,
      label: "KOS-1042 · Deposit (50%)",
      description: "KOS-1042 · Azimut 55 · Sat, Nov 21, 2026",
      expiresAt: new Date(NOW.getTime() + 30 * MIN),
    });
    // Session expiry + 5 minutes, since the quote hold ends sooner.
    expect(m.holdTripDates).toHaveBeenCalledWith(ctx, {
      tripId: "trip1",
      kind: "CHECKOUT_HOLD",
      expiresAt: new Date(NOW.getTime() + 35 * MIN),
      imports: "skip",
    });
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ type: "payment.checkout_started" })
    );
  });

  it("charges the amount on the button they pressed, or nothing", async () => {
    const pay = (shownCents: number) =>
      prepareCheckout(ctx, { tripId: "trip1", option: "DEPOSIT", terms: null, shownCents });
    await expect(pay(46_798)).rejects.toMatchObject({
      violations: [
        {
          code: "PRICE_CHANGED",
          message:
            "The price changed. Nothing was charged. It's now $500.00: check the price, then press again.",
        },
      ],
    });
    expect(m.insertPendingStripePayment).not.toHaveBeenCalled();
    expect(await pay(50_000)).toMatchObject({ amountCents: 50_000 });
  });

  it("never shortens a longer quote hold", async () => {
    const later = new Date(NOW.getTime() + 24 * 60 * MIN);
    m.getTripHold.mockResolvedValue({ kind: "QUOTE_HOLD", expiresAt: later });
    await prepareCheckout(ctx, { tripId: "trip1", option: "FULL", terms: null });
    expect(m.holdTripDates).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ expiresAt: later })
    );
  });

  it("reuses an open checkout for the same option and amount", async () => {
    m.listPaymentsForTrip.mockResolvedValue([pending({})]);
    const prep = await prepareCheckout(ctx, { tripId: "trip1", option: "DEPOSIT", terms: null });
    expect(prep).toMatchObject({ paymentId: "old", reuseUrl: "https://checkout.stripe.com/c/old" });
    expect(m.insertPendingStripePayment).not.toHaveBeenCalled();
    expect(m.closePayment).not.toHaveBeenCalled();
  });

  it("replaces an open checkout that asks something else, or is about to expire", async () => {
    m.listPaymentsForTrip.mockResolvedValue([
      pending({
        id: "a",
        checkoutOption: "FULL",
        amountCents: 100_000,
        stripeCheckoutSessionId: "cs_a",
      }),
      pending({
        id: "b",
        checkoutExpiresAt: new Date(NOW.getTime() + 4 * MIN),
        stripeCheckoutSessionId: "cs_b",
      }),
      pending({ id: "c", stripeCheckoutSessionId: null, stripeCheckoutUrl: null }),
      pending({ id: "done", state: "SUCCEEDED" }),
    ]);
    const prep = await prepareCheckout(ctx, { tripId: "trip1", option: "DEPOSIT", terms: null });
    expect(prep.paymentId).toBe("new");
    expect(prep.expireSessionIds).toEqual(["cs_a", "cs_b"]);
    expect(m.closePayment.mock.calls.map((c) => c[1])).toEqual(["a", "b", "c"]);
  });

  it("refuses an option the trip doesn't offer", async () => {
    m.loadTripMoneyFacts.mockResolvedValue(new Map([["trip1", facts("RESERVED")]]));
    m.lockTrip.mockResolvedValue(locked("RESERVED"));
    await expect(
      prepareCheckout(ctx, { tripId: "trip1", option: "DEPOSIT", terms: null })
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("holds nothing for a booked trip's balance", async () => {
    m.loadTripMoneyFacts.mockResolvedValue(new Map([["trip1", facts("RESERVED")]]));
    m.lockTrip.mockResolvedValue(locked("RESERVED"));
    const prep = await prepareCheckout(ctx, { tripId: "trip1", option: "BALANCE", terms: null });
    expect(prep).toMatchObject({ amountCents: 100_000, label: "KOS-1042 · Balance" });
    expect(m.holdTripDates).not.toHaveBeenCalled();
  });

  it("refuses a trip that can't be paid", async () => {
    m.lockTrip.mockResolvedValue(locked("LOST"));
    await expect(
      prepareCheckout(ctx, { tripId: "trip1", option: "FULL", terms: null })
    ).rejects.toBeInstanceOf(StageError);
  });

  it("refuses a trip with an active boat that has no charter price, and holds nothing", async () => {
    const boat = (tripBoatId: string, removedAt: Date | null = null) => ({
      tripBoatId,
      ownerAccountId: "house",
      ownerIsHouse: true,
      ownerPayCents: null,
      ownerPaySetAt: null,
      captainCostCents: null,
      startsAt: new Date("2026-11-21T14:00:00Z"),
      endsAt: new Date("2026-11-21T18:00:00Z"),
      removedAt,
    });
    const added = { ...facts(), boats: [boat("tb1"), boat("tb2")] };
    m.loadTripMoneyFacts.mockResolvedValue(new Map([["trip1", added]]));
    await expect(
      prepareCheckout(ctx, { tripId: "trip1", option: "DEPOSIT", terms: null })
    ).rejects.toBeInstanceOf(ConflictError);
    expect(m.holdTripDates).not.toHaveBeenCalled();
    expect(m.insertPendingStripePayment).not.toHaveBeenCalled();

    // A dropped boat with no price is no obstacle.
    const dropped = { ...facts(), boats: [boat("tb1"), boat("tb2", NOW)] };
    m.loadTripMoneyFacts.mockResolvedValue(new Map([["trip1", dropped]]));
    const prep = await prepareCheckout(ctx, { tripId: "trip1", option: "DEPOSIT", terms: null });
    expect(prep.paymentId).toBe("new");
  });

  it("asks a guest who hasn't agreed to the terms yet, and records the tick once", async () => {
    m.lockTrip.mockResolvedValue(locked("QUOTED", null));
    const refused = prepareCheckout(ctx, { tripId: "trip1", option: "DEPOSIT", terms: null });
    await expect(refused).rejects.toBeInstanceOf(RuleError);
    await expect(refused).rejects.toMatchObject({
      violations: [expect.objectContaining({ code: "TERMS_NOT_AGREED" })],
    });
    expect(m.recordTermsAccepted).not.toHaveBeenCalled();
    expect(m.insertPendingStripePayment).not.toHaveBeenCalled();

    const terms = { ip: "203.0.113.7", userAgent: "Safari" };
    await prepareCheckout(ctx, { tripId: "trip1", option: "DEPOSIT", terms });
    expect(m.recordTermsAccepted).toHaveBeenCalledWith(ctx.tx, "trip1", {
      ...terms,
      at: NOW,
      userId: "u1",
    });
  });

  it("doesn't record the tick again on a trip already agreed", async () => {
    await prepareCheckout(ctx, {
      tripId: "trip1",
      option: "DEPOSIT",
      terms: { ip: null, userAgent: null },
    });
    expect(m.recordTermsAccepted).not.toHaveBeenCalled();
  });
});
