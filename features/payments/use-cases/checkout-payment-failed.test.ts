import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TripRow } from "@/features/trips/trip.types";
import type { Ctx } from "@/shared/lib/use-case";
import type { PaymentRow } from "../payment.types";

const m = vi.hoisted(() => ({
  getPaymentBySession: vi.fn(),
  getPaymentTripContext: vi.fn(),
  closePayment: vi.fn(),
  lockPayment: vi.fn(),
  lockTrip: vi.fn(),
  updateTrip: vi.fn(),
  moneyNow: vi.fn(),
  getTripHold: vi.fn(),
  releaseTripDates: vi.fn(),
  logEvent: vi.fn(),
  alertTeam: vi.fn(),
  sendPaymentFailedFlow: vi.fn(),
}));
vi.mock("@/features/payments/queries/payments.reads", () => ({
  getPaymentBySession: m.getPaymentBySession,
  getPaymentTripContext: m.getPaymentTripContext,
}));
vi.mock("@/features/payments/queries/payments.writes", () => ({
  closePayment: m.closePayment,
  lockPayment: m.lockPayment,
}));
vi.mock("@/features/trips/queries/trips.writes", () => ({
  lockTrip: m.lockTrip,
  updateTrip: m.updateTrip,
}));
vi.mock("@/features/trips/use-cases/trip-helpers", () => ({ moneyNow: m.moneyNow }));
vi.mock("@/features/availability/queries/busy-time.reads", () => ({ getTripHold: m.getTripHold }));
vi.mock("@/features/availability/use-cases/release-trip-dates", () => ({
  releaseTripDates: m.releaseTripDates,
}));
vi.mock("@/features/history/log", () => ({ logEvent: m.logEvent }));
vi.mock("@/features/messaging/alerts", () => ({ alertTeam: m.alertTeam }));
vi.mock("./payment-messages.flow", () => ({ sendPaymentFailedFlow: m.sendPaymentFailedFlow }));

const { markCheckoutFailed } = await import("./checkout-payment-failed");

const ASKED_AGAIN = "The guest was asked to pay again from their trip page.";
const NOTHING_LEFT = "Nothing is left to pay on this trip, so the guest wasn't asked to pay again.";

const trip = (stage: TripRow["stage"]) =>
  ({ id: "trip1", stage, hiddenUntilPaid: false }) as TripRow;
const payment = {
  id: "pay1",
  tripId: "trip1",
  amountCents: 104_000,
  state: "PROCESSING",
  stripePaymentIntentId: null,
} as PaymentRow;

function harness() {
  const effects: (() => Promise<unknown>)[] = [];
  const ctx: Ctx = {
    tx: {} as Ctx["tx"],
    actor: { kind: "STRIPE", eventId: null },
    now: new Date("2026-10-22T15:00:00Z"),
    after: (e) => void effects.push(e),
  };
  return { ctx, run: async () => Promise.all(effects.map((e) => e())) };
}

/** The team alert's note after the bank payment failed with this much left to pay. */
async function noteWith(balanceCents: number, stage: TripRow["stage"] = "RESERVED") {
  m.moneyNow.mockResolvedValue({ money: { balanceCents } });
  const { ctx, run } = harness();
  expect(await markCheckoutFailed(ctx, trip(stage), payment)).toBe(true);
  await run();
  return (m.alertTeam.mock.lastCall![0] as { note: string }).note;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.closePayment.mockResolvedValue({ changed: true });
  m.getTripHold.mockResolvedValue(null);
  m.getPaymentTripContext.mockResolvedValue({
    tripRef: "KOS-1042",
    customer: { id: "cust1", name: "Ana" },
  });
});

describe("markCheckoutFailed's team alert", () => {
  it("says the guest was asked to pay again while something is left to pay", async () => {
    expect(await noteWith(104_000)).toBe(ASKED_AGAIN);
    expect(m.sendPaymentFailedFlow).toHaveBeenCalledWith({ paymentId: "pay1" });
  });

  it("says nothing is left to pay when the balance was paid another way meanwhile", async () => {
    // KOS-1054: staff took the same money by hand while the bank payment was clearing.
    expect(await noteWith(0)).toBe(NOTHING_LEFT);
    // The balance is read once the payment is FAILED, so it no longer counts as clearing.
    expect(m.moneyNow.mock.invocationCallOrder[0]).toBeGreaterThan(
      m.closePayment.mock.invocationCallOrder[0]
    );
  });

  it("keeps the freed-dates line first on a Quoted trip, with either ending", async () => {
    const freed = "The trip isn't reserved by this payment, and its dates are free again.";
    expect(await noteWith(104_000, "QUOTED")).toBe(`${freed} ${ASKED_AGAIN}`);
    expect(await noteWith(0, "QUOTED")).toBe(`${freed} ${NOTHING_LEFT}`);
  });

  it("reads and queues nothing when another call failed the payment first", async () => {
    m.closePayment.mockResolvedValue({ changed: false });
    const { ctx, run } = harness();
    expect(await markCheckoutFailed(ctx, trip("RESERVED"), payment)).toBe(false);
    await run();
    expect(m.moneyNow).not.toHaveBeenCalled();
    expect(m.alertTeam).not.toHaveBeenCalled();
  });
});
