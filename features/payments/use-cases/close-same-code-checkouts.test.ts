import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/shared/lib/auth/actor";
import type { Ctx } from "@/shared/lib/use-case";

/** One open checkout per code: what is closed, in which order, and when nothing may open. */
const m = vi.hoisted(() => ({
  getOfferTrip: vi.fn(),
  getSpentCode: vi.fn(),
  lockOffer: vi.fn(),
  cancelCheckoutsWithCode: vi.fn(),
  expireSessions: vi.fn(),
  fulfillCheckoutFlow: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/shared/lib/use-case", () => ({
  runUseCase: <I, O>(uc: (ctx: Ctx, input: I) => Promise<O>, input: I, actor: Actor) =>
    uc({ tx: {} as Ctx["tx"], actor, now: NOW, after: () => undefined }, input),
}));
vi.mock("@/features/offers/queries/offers.reads", () => ({
  getOfferTrip: m.getOfferTrip,
  getSpentCode: m.getSpentCode,
}));
vi.mock("@/features/offers/queries/offers.writes", () => ({ lockOffer: m.lockOffer }));
vi.mock("@/features/payments/queries/payments.writes", () => ({
  cancelCheckoutsWithCode: m.cancelCheckoutsWithCode,
}));
vi.mock("@/features/payments/stripe/checkout", () => ({ expireSessions: m.expireSessions }));
vi.mock("./fulfill-checkout.flow", () => ({ fulfillCheckoutFlow: m.fulfillCheckoutFlow }));

const { closeSameCodeCheckoutsFlow } = await import("./close-same-code-checkouts.flow");
const { ConflictError } = await import("@/shared/lib/errors");

const NOW = new Date("2026-12-23T15:00:00Z");
const close = () => closeSameCodeCheckoutsFlow({ tripId: "trip-2", paymentId: "pay-2" });
const order = (f: { mock: { invocationCallOrder: number[] } }) => f.mock.invocationCallOrder[0];

beforeEach(() => {
  vi.resetAllMocks();
  m.getOfferTrip.mockResolvedValue({ id: "trip-2", customerId: "robin", offerId: "offer-1" });
  m.getSpentCode.mockResolvedValue(null);
  m.lockOffer.mockResolvedValue({ id: "offer-1", openTo: "ANYONE" });
  m.cancelCheckoutsWithCode.mockResolvedValue(["cs_1"]);
  m.fulfillCheckoutFlow.mockResolvedValue({ kind: "expired", tripId: null });
});

describe("closeSameCodeCheckoutsFlow", () => {
  it("does nothing for a trip without a code", async () => {
    m.getOfferTrip.mockResolvedValue({ id: "trip-2", customerId: "robin", offerId: null });
    await close();
    expect(m.lockOffer).not.toHaveBeenCalled();
    expect(m.expireSessions).not.toHaveBeenCalled();
  });

  it("closes the guest's others under the offer's lock, then at Stripe", async () => {
    await close();
    expect(m.cancelCheckoutsWithCode).toHaveBeenCalledWith(expect.anything(), {
      paymentId: "pay-2",
      tripId: "trip-2",
      customerId: "robin",
      offerId: "offer-1",
      firstBooking: false,
      now: NOW,
    });
    expect(order(m.lockOffer)).toBeLessThan(order(m.cancelCheckoutsWithCode));
    expect(m.expireSessions).toHaveBeenCalledWith(["cs_1"]);
    expect(m.fulfillCheckoutFlow).toHaveBeenCalledWith("cs_1", "sweeper");
    expect(order(m.expireSessions)).toBeLessThan(order(m.fulfillCheckoutFlow));
  });

  it("takes any first-booking code together for a first-booking offer", async () => {
    m.lockOffer.mockResolvedValue({ id: "offer-1", openTo: "FIRST_BOOKING" });
    await close();
    expect(m.cancelCheckoutsWithCode.mock.calls[0][1]).toMatchObject({ firstBooking: true });
  });

  it("stops one that another closed first", async () => {
    m.cancelCheckoutsWithCode.mockResolvedValue(null);
    await expect(close()).rejects.toBeInstanceOf(ConflictError);
    expect(m.expireSessions).not.toHaveBeenCalled();
  });

  it("refuses when the other one turned out to be paid", async () => {
    m.fulfillCheckoutFlow.mockResolvedValue({ kind: "recorded" });
    m.getSpentCode.mockResolvedValue({
      code: "HOLIDAY",
      reason: "ALREADY_USED",
      tripRef: "KOS-1042",
    });
    await expect(close()).rejects.toMatchObject({
      violations: [
        { code: "OFFER_ALREADY_USED", message: "You've already used HOLIDAY, so it came off." },
      ],
    });
  });

  it("opens nothing while Stripe can't close the other", async () => {
    m.fulfillCheckoutFlow.mockResolvedValue({ kind: "open", tripId: "trip-1" });
    await expect(close()).rejects.toThrow("couldn't be closed");
  });
});
