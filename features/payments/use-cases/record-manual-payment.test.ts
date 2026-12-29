import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TripRow } from "@/features/trips/trip.types";
import type { RuleViolation } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import type { PaymentRow } from "../payment.types";

const m = vi.hoisted(() => ({
  getPaymentTripContext: vi.fn(),
  listPaymentsForTrip: vi.fn(),
  cancelOpenCheckouts: vi.fn(),
  insertManualPayment: vi.fn(),
  lockTrip: vi.fn(),
  reserveIfPaid: vi.fn(),
  moneyNow: vi.fn(),
  logEvent: vi.fn(),
  alertTeam: vi.fn(),
  sendReceiptFlow: vi.fn(),
  maybeInviteGuestFlow: vi.fn(),
  expireCheckoutSessionsFlow: vi.fn(),
}));
vi.mock("@/features/payments/queries/payments.reads", () => ({
  getPaymentTripContext: m.getPaymentTripContext,
  listPaymentsForTrip: m.listPaymentsForTrip,
}));
vi.mock("@/features/payments/queries/payments.writes", () => ({
  cancelOpenCheckouts: m.cancelOpenCheckouts,
  insertManualPayment: m.insertManualPayment,
}));
vi.mock("@/features/trips/queries/trips.writes", () => ({ lockTrip: m.lockTrip }));
vi.mock("@/features/trips/use-cases/reserve-if-paid", () => ({ reserveIfPaid: m.reserveIfPaid }));
vi.mock("@/features/trips/use-cases/trip-helpers", () => ({ moneyNow: m.moneyNow }));
vi.mock("@/features/history/log", () => ({ logEvent: m.logEvent }));
vi.mock("@/features/messaging/alerts", () => ({ alertTeam: m.alertTeam }));
vi.mock("./send-receipt.flow", () => ({ sendReceiptFlow: m.sendReceiptFlow }));
vi.mock("./maybe-invite-guest.flow", () => ({ maybeInviteGuestFlow: m.maybeInviteGuestFlow }));
vi.mock("./expire-checkout-sessions.flow", () => ({
  expireCheckoutSessionsFlow: m.expireCheckoutSessionsFlow,
}));

const { recordManualPayment } = await import("./record-manual-payment");
const { RuleError } = await import("@/shared/lib/errors");

const NOW = new Date("2026-10-22T15:00:00Z");
const RECEIVED = new Date("2026-10-21T16:00:00Z");

/** A $2,080.00 trip with its $1,040.00 deposit paid: $1,040.00 is left to pay. */
const HALF_PAID = { totalCents: 208_000, balanceCents: 104_000 };
/** The same trip while the guest's bank payment of the balance clears: clearing isn't paid yet. */
const BALANCE_CLEARING = { ...HALF_PAID, clearingCents: 104_000 };

const CLEARING: RuleViolation = {
  code: "PAYMENT_CLEARING",
  message:
    "A bank payment of $1,040.00 is still clearing on this trip. Record this only if it's other money: the same money taken twice is a refund once it lands.",
  hard: false,
};
/** $1,290.00 against the $1,040.00 that's left. */
const OVER_BY_250: RuleViolation = {
  code: "PAYMENT_OVER_BALANCE",
  message:
    "This is $250.00 more than what's left to pay on this trip. Record it only if the guest paid that much.",
  hard: false,
};

const trip = (stage: TripRow["stage"]) =>
  ({ id: "trip1", stage, hiddenUntilPaid: false }) as TripRow;

function payment(p: Partial<PaymentRow> = {}): PaymentRow {
  return {
    id: "pay0",
    tripId: "trip1",
    amountCents: 104_000,
    state: "SUCCEEDED",
    method: "CARD",
    checkoutOption: null,
    stripeCheckoutSessionId: null,
    stripeCheckoutUrl: null,
    checkoutExpiresAt: null,
    stripePaymentIntentId: null,
    stripeChargeId: null,
    stripeCustomerId: null,
    stripeMethodType: null,
    stripeFeeCents: null,
    reference: null,
    note: null,
    idempotencyKey: null,
    recordedByUserId: null,
    receivedAt: RECEIVED,
    createdAt: RECEIVED,
    updatedAt: RECEIVED,
    ...p,
  };
}

/** The trip's money as the use case reads it under the trip's lock. */
function tripHas(money: { totalCents: number; balanceCents: number; clearingCents?: number }) {
  m.moneyNow.mockResolvedValue({ money: { clearingCents: 0, ...money } });
}

/** A Zelle payment as the Record a payment form sends it. */
function zelle(
  amountCents: number,
  o: { idempotencyKey?: string; acknowledgeWarnings?: boolean } = {}
) {
  return {
    tripId: "trip1",
    amountCents,
    method: "ZELLE" as const,
    receivedAt: RECEIVED,
    idempotencyKey: "key1",
    ...o,
  };
}

/** The row a Zelle payment of this amount is recorded as. */
const row = (amountCents: number) => ({
  tripId: "trip1",
  amountCents,
  method: "ZELLE",
  receivedAt: RECEIVED,
  reference: null,
  note: null,
  recordedByUserId: "staff1",
  idempotencyKey: "key1",
  createdAt: NOW,
});

function harness() {
  const effects: (() => Promise<unknown>)[] = [];
  const ctx: Ctx = {
    tx: {} as Ctx["tx"],
    actor: { kind: "STAFF", userId: "staff1", roles: ["admin"] },
    now: NOW,
    after: (e) => void effects.push(e),
  };
  return { ctx, effects, run: async () => Promise.all(effects.map((e) => e())) };
}

/** What the use case asks in place of recording: the rule error it rejects with. */
async function asked(ctx: Ctx, input: ReturnType<typeof zelle>) {
  const error: unknown = await recordManualPayment(ctx, input).catch((e: unknown) => e);
  if (!(error instanceof RuleError)) {
    throw new Error("recordManualPayment recorded it without asking", { cause: error });
  }
  return error;
}

/** No payment row, no event, and nothing waiting for the commit. */
function expectNothingRecorded(effects: unknown[]) {
  expect(m.insertManualPayment).not.toHaveBeenCalled();
  expect(m.logEvent).not.toHaveBeenCalled();
  expect(m.reserveIfPaid).not.toHaveBeenCalled();
  expect(m.cancelOpenCheckouts).not.toHaveBeenCalled();
  expect(effects).toHaveLength(0);
}

beforeEach(() => {
  vi.clearAllMocks();
  m.lockTrip.mockResolvedValue(trip("RESERVED"));
  m.listPaymentsForTrip.mockResolvedValue([payment()]);
  tripHas(HALF_PAID);
  m.insertManualPayment.mockResolvedValue({ id: "pay1", created: true });
  m.getPaymentTripContext.mockResolvedValue({
    tripRef: "KOS-1042",
    customer: { id: "cust1", name: "Ana" },
  });
  m.reserveIfPaid.mockResolvedValue("unchanged");
  m.cancelOpenCheckouts.mockResolvedValue([]);
});

describe("what recordManualPayment asks before it records", () => {
  it("asks about an amount above what's left to pay on an open trip, and records nothing", async () => {
    const { ctx, effects } = harness();
    const error = await asked(ctx, zelle(129_000));
    expect(error.violations).toEqual([OVER_BY_250]);
    // What the form shows above "Continue anyway".
    expect(error.message).toBe(OVER_BY_250.message);
    expectNothingRecorded(effects);
    // Judged on the trip's money as it is under the lock, not on the form's figures.
    expect(m.moneyNow).toHaveBeenCalledWith(ctx, "trip1");
    expect(m.moneyNow.mock.invocationCallOrder[0]).toBeGreaterThan(
      m.lockTrip.mock.invocationCallOrder[0]
    );
  });

  it("asks about a single cent above what's left", async () => {
    const { ctx, effects } = harness();
    expect((await asked(ctx, zelle(104_001))).violations).toEqual([
      {
        code: "PAYMENT_OVER_BALANCE",
        message:
          "This is $0.01 more than what's left to pay on this trip. Record it only if the guest paid that much.",
        hard: false,
      },
    ]);
    expectNothingRecorded(effects);
  });

  it("records an amount equal to what's left without asking", async () => {
    const { ctx, effects, run } = harness();
    const out = await recordManualPayment(ctx, zelle(104_000));
    expect(out).toEqual({ paymentId: "pay1", reserve: "unchanged" });
    expect(m.insertManualPayment).toHaveBeenCalledTimes(1);
    expect(m.insertManualPayment).toHaveBeenCalledWith(ctx.tx, row(104_000));
    expect(m.logEvent).toHaveBeenCalledTimes(1);
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({
        tripId: "trip1",
        type: "payment.recorded",
        summary: "Payment recorded: $1,040.00 by Zelle",
        data: { paymentId: "pay1" },
      })
    );
    expect(effects).toHaveLength(2); // the receipt, the guest's invitation
    await run();
    expect(m.sendReceiptFlow).toHaveBeenCalledWith({ paymentId: "pay1" });
    expect(m.maybeInviteGuestFlow).toHaveBeenCalledWith({ tripId: "trip1" });
    expect(m.alertTeam).not.toHaveBeenCalled();
  });

  it("asks about a bank payment that is clearing even when the amount is within what's left", async () => {
    // KOS-1054: the guest's bank payment of the balance is clearing, and staff enter the same money.
    tripHas(BALANCE_CLEARING);
    const { ctx, effects } = harness();
    const error = await asked(ctx, zelle(104_000));
    expect(error.violations).toEqual([CLEARING]);
    expect(error.message).toBe(CLEARING.message);
    expectNothingRecorded(effects);
  });

  it("asks both in one go, the clearing payment first, when the amount is also above what's left", async () => {
    tripHas(BALANCE_CLEARING);
    const { ctx, effects } = harness();
    const error = await asked(ctx, zelle(129_000));
    expect(error.violations).toEqual([CLEARING, OVER_BY_250]);
    expect(error.message).toBe(`${CLEARING.message} ${OVER_BY_250.message}`);
    expectNothingRecorded(effects);
  });

  it.each([
    ["an amount above what's left", HALF_PAID, [OVER_BY_250]],
    [
      "a clearing bank payment and an amount above what's left",
      BALANCE_CLEARING,
      [CLEARING, OVER_BY_250],
    ],
  ])("records it once staff say to continue anyway: %s", async (_, money, questions) => {
    tripHas(money);
    const { ctx, effects, run } = harness();
    // The first press is asked, and "Continue anyway" sends the same form again.
    expect((await asked(ctx, zelle(129_000, { acknowledgeWarnings: false }))).violations).toEqual(
      questions
    );
    expectNothingRecorded(effects);

    const out = await recordManualPayment(ctx, zelle(129_000, { acknowledgeWarnings: true }));
    expect(out).toEqual({ paymentId: "pay1", reserve: "unchanged" });
    expect(m.insertManualPayment).toHaveBeenCalledTimes(1);
    expect(m.insertManualPayment).toHaveBeenCalledWith(ctx.tx, row(129_000));
    expect(m.logEvent).toHaveBeenCalledTimes(1);
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({
        type: "payment.recorded",
        summary: "Payment recorded: $1,290.00 by Zelle",
      })
    );
    expect(effects).toHaveLength(2);
    await run();
    expect(m.sendReceiptFlow).toHaveBeenCalledWith({ paymentId: "pay1" });
  });

  it.each([
    ["Lost", "LOST"],
    ["Cancelled", "CANCELLED"],
  ] as const)(
    "doesn't ask about the amount on a %s trip: it's recorded and raised with the team",
    async (word, stage) => {
      m.lockTrip.mockResolvedValue(trip(stage));
      // A closed trip's balance is 0 whatever was paid, so any amount is above it.
      tripHas({ totalCents: 208_000, balanceCents: 0 });
      m.reserveIfPaid.mockResolvedValue("not_open");
      const { ctx, effects, run } = harness();
      const out = await recordManualPayment(ctx, zelle(50_000));
      expect(out).toEqual({ paymentId: "pay1", reserve: "not_open" });
      expect(m.insertManualPayment).toHaveBeenCalledTimes(1);
      expect(m.insertManualPayment).toHaveBeenCalledWith(ctx.tx, row(50_000));
      expect(m.logEvent).toHaveBeenCalledWith(
        ctx,
        expect.objectContaining({
          tripId: "trip1",
          type: "payment.on_closed_trip",
          summary: `$500.00 was recorded on a ${word} trip`,
          data: { paymentId: "pay1", stage },
        })
      );
      expect(effects).toHaveLength(3); // the closed-trip alert, the receipt, the guest's invitation
      await run();
      expect(m.alertTeam).toHaveBeenCalledTimes(1);
      expect(m.alertTeam).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "payment_on_closed_trip",
          subject: "Payment on a closed trip: KOS-1042",
          note: "Decide on the trip page whether to reopen the trip or give the money back.",
          tripId: "trip1",
          dedupeKey: "team:payment_on_closed_trip:pay1",
        })
      );
    }
  );

  it("still asks about a clearing bank payment on a closed trip, and only that", async () => {
    m.lockTrip.mockResolvedValue(trip("CANCELLED"));
    tripHas({ totalCents: 208_000, balanceCents: 0, clearingCents: 104_000 });
    const { ctx, effects } = harness();
    expect((await asked(ctx, zelle(50_000))).violations).toEqual([CLEARING]);
    expectNothingRecorded(effects);
  });

  it("doesn't ask about the amount on a trip with a total of $0", async () => {
    // Nothing is priced yet, so nothing is left to pay and any amount is above it.
    m.lockTrip.mockResolvedValue(trip("QUOTED"));
    m.listPaymentsForTrip.mockResolvedValue([]);
    tripHas({ totalCents: 0, balanceCents: 0 });
    const { ctx, effects } = harness();
    const out = await recordManualPayment(ctx, zelle(50_000));
    expect(out).toEqual({ paymentId: "pay1", reserve: "unchanged" });
    expect(m.insertManualPayment).toHaveBeenCalledTimes(1);
    expect(m.insertManualPayment).toHaveBeenCalledWith(ctx.tx, row(50_000));
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({ type: "payment.recorded" })
    );
    expect(effects).toHaveLength(2);
  });

  it("doesn't ask a retry of a request it already recorded, whatever the trip's money says now", async () => {
    // The first press recorded $1,290.00 under key1 while the bank payment was clearing.
    // Its own payment took the balance to $0, so the double click is above it by all of it.
    m.listPaymentsForTrip.mockResolvedValue([
      payment(),
      payment({ id: "pay2", state: "PROCESSING", method: "BANK_DEBIT" }),
      payment({
        id: "pay1",
        amountCents: 129_000,
        method: "ZELLE",
        idempotencyKey: "key1",
        recordedByUserId: "staff1",
      }),
    ]);
    tripHas({ totalCents: 208_000, balanceCents: 0, clearingCents: 104_000 });
    m.insertManualPayment.mockResolvedValue({ id: "pay1", created: false });
    const { ctx, effects } = harness();

    // Other money (a new form, another key) is asked both on this trip.
    const other = await asked(ctx, zelle(129_000, { idempotencyKey: "key2" }));
    expect(other.violations.map((v) => v.code)).toEqual([
      "PAYMENT_CLEARING",
      "PAYMENT_OVER_BALANCE",
    ]);
    expect(other.violations[1].message).toBe(
      "This is $1,290.00 more than what's left to pay on this trip. Record it only if the guest paid that much."
    );
    expectNothingRecorded(effects);

    // The retry isn't: the insert finds the payment already there, and nothing more happens.
    const out = await recordManualPayment(ctx, zelle(129_000));
    expect(out).toEqual({ paymentId: "pay1", reserve: "unchanged" });
    expect(m.insertManualPayment).toHaveBeenCalledTimes(1);
    expect(m.insertManualPayment).toHaveBeenCalledWith(ctx.tx, row(129_000));
    expect(m.logEvent).not.toHaveBeenCalled();
    expect(m.reserveIfPaid).not.toHaveBeenCalled();
    expect(m.cancelOpenCheckouts).not.toHaveBeenCalled();
    expect(effects).toHaveLength(0);
  });
});
