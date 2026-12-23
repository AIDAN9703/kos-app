import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OfferCheck } from "@/features/offers/offer.types";
import type { BoatRuleFacts } from "@/features/trips/domain/boat-rules";

/**
 * The booking page's price with a code in it, and what a refused booking comes back with. The code
 * has its own answer (`offer`): it never stops a booking, and the price is always the one the
 * guest would pay.
 */
const m = vi.hoisted(() => ({
  checkMyCode: vi.fn(),
  runUseCase: vi.fn(),
  startInstantBookFlow: vi.fn(),
  rates: [] as unknown[],
}));

vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/app-settings/queries/policy.reads", () => ({
  getPolicy: async () => ({ serviceFeeBps: 399 }),
}));
vi.mock("@/features/availability/queries/busy-time.reads", () => ({
  findBusyConflicts: async () => [],
}));
vi.mock("@/features/availability/queries/imported-events.reads", () => ({
  findImportClashes: async () => [],
}));
vi.mock("@/features/boats/queries/boat-rates.reads", () => ({ getRates: vi.fn() }));
vi.mock("@/features/trips/queries/trip-boats.reads", () => ({
  getBoatRuleFacts: async (_q: unknown, [boatId]: string[]) =>
    new Map([[boatId, { ...FACTS, boatId, rates: m.rates }]]),
}));
vi.mock("@/features/trips/queries/trip-lines.reads", () => ({
  getAddOnPrices: async () => new Map(),
}));
vi.mock("@/features/trips/trip-access", () => ({ assertMyTrip: vi.fn() }));
vi.mock("@/features/offers/my-offer.data", () => ({ checkMyCode: m.checkMyCode }));
vi.mock("@/features/offers/code-tries", () => ({
  withCodeTry: (_code: unknown, book: () => unknown) => book(),
}));
vi.mock("@/shared/lib/utils/auth-utils", () => ({
  assertSignedIn: async () => ({ id: "guest-1", emailVerified: true }),
}));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("@/features/trips/use-cases", () => ({ requestToBook: vi.fn() }));
vi.mock("./use-cases", () => ({
  startCheckoutFlow: vi.fn(),
  startInstantBookFlow: m.startInstantBookFlow,
  fulfillCheckoutFlow: vi.fn(),
}));

const { quoteBoatPrice } = await import("./checkout.data");
const { requestToBookAction, startInstantBookAction } = await import("./checkout.actions");
const { offerViolation } = await import("@/features/offers/domain/offer-rules");
const { priceChanged } = await import("@/features/trips/domain/pricing");
const { RuleError } = await import("@/shared/lib/errors");

const RATE = {
  id: "rate-4h",
  unit: "HOUR",
  quantity: 4,
  guestPriceCents: 100_000,
  ownerNetCents: 80_000,
  isActive: true,
};
const FACTS: Omit<BoatRuleFacts, "boatId" | "rates"> = {
  name: "Sea Ray",
  active: true,
  regionId: "miami",
  timezone: "America/New_York",
  capacity: 12,
  minRentalHours: null,
  advanceNoticeHours: null,
  operatingStartMinute: null,
  operatingEndMinute: null,
  insuranceExpiry: null,
  instantBook: true,
  turnaroundMinutes: 30,
  ownerAccountId: "owner-1",
  ownerIsHouse: false,
  markupPercent: 15,
  cleaningFeeCents: 15_000,
};
const starts = new Date(Date.now() + 30 * 86_400_000);
starts.setUTCHours(15, 0, 0, 0);
const BOAT = {
  boatId: "5b0f3a2e-8f9c-4d1a-9a57-0c2d3e4f5a6b",
  startsAt: starts.toISOString(),
  endsAt: new Date(starts.getTime() + 4 * 3_600_000).toISOString(),
  guestCount: 6,
};
const BOOKING = {
  boat: BOAT,
  expectedTotalCents: 109_190,
  offerCode: "HOLIDAY",
  termsAgreed: true,
};
const PLAIN_TOTAL = 119_589;
const CODE_TOTAL = 109_190;

const works: OfferCheck = {
  ok: true,
  terms: {
    offerId: "offer-1",
    code: "HOLIDAY",
    percentBps: 1_000,
    amountCents: null,
    minCharterCents: null,
  },
  openTo: "ANYONE",
  endsAt: null,
  note: null,
};
const usedUp = { ok: false, reason: "USED_UP", message: "That code has been used up." } as const;

beforeEach(() => {
  vi.clearAllMocks();
  m.rates = [RATE];
  m.checkMyCode.mockResolvedValue(works);
});

describe("the price with a code", () => {
  it("is what it always was without one, and no code is looked up", async () => {
    for (const offerCode of [undefined, null, " "]) {
      const quote = await quoteBoatPrice({ ...BOAT, offerCode });
      expect(quote).toMatchObject({ totalCents: PLAIN_TOTAL, offer: null, problems: [] });
      expect(quote.lines.map((l) => [l.kind, l.amountCents])).toEqual([
        ["CHARTER", 100_000],
        ["CLEANING", 15_000],
        ["SERVICE_FEE", 4_589],
      ]);
    }
    expect(m.checkMyCode).not.toHaveBeenCalled();
  });

  it("takes it off the charter and says what it saves", async () => {
    const quote = await quoteBoatPrice({ ...BOAT, offerCode: " holiday " });
    expect(m.checkMyCode).toHaveBeenCalledWith({ code: "HOLIDAY", charterCents: 100_000 });
    expect(quote.offer).toEqual({ ok: true, code: "HOLIDAY", savesCents: 10_000, note: null });
    expect(quote.lines).toContainEqual({
      kind: "DISCOUNT",
      label: "HOLIDAY: 10% off the charter",
      amountCents: -10_000,
    });
    expect(quote.totalCents).toBe(CODE_TOTAL);
  });

  it("is the price without it, and says why, when it doesn't work: never a problem", async () => {
    m.checkMyCode.mockResolvedValue(usedUp);
    const quote = await quoteBoatPrice({ ...BOAT, offerCode: "HOLIDAY" });
    expect(quote.offer).toEqual({ ...usedUp, code: "HOLIDAY" });
    expect(quote.problems).toEqual([]);
    expect(quote.totalCents).toBe(PLAIN_TOTAL);
  });

  it("answers a text too long to be a code, with the price", async () => {
    m.checkMyCode.mockResolvedValue({ ok: false, reason: "NOT_VALID", message: "No." });
    const quote = await quoteBoatPrice({ ...BOAT, offerCode: "X".repeat(500) });
    expect(m.checkMyCode.mock.calls[0][0].code).toHaveLength(40);
    expect(quote).toMatchObject({ totalCents: PLAIN_TOTAL, offer: { ok: false } });
  });

  it("waits on a length with no rate: no charter to check, nothing saved yet", async () => {
    m.rates = [];
    const quote = await quoteBoatPrice({ ...BOAT, offerCode: "HOLIDAY" });
    expect(m.checkMyCode).toHaveBeenCalledWith({ code: "HOLIDAY", charterCents: null });
    expect(quote).toMatchObject({ priced: false, totalCents: 0, lines: [] });
    expect(quote.offer).toEqual({
      ok: true,
      code: "HOLIDAY",
      savesCents: 0,
      note: "It comes off when we send you the price.",
    });
  });
});

describe("a booking refused for its price or its code", () => {
  it("comes back with the new price, and asks them to press again", async () => {
    m.runUseCase.mockRejectedValue(new RuleError(priceChanged(100, CODE_TOTAL)));
    const result = await requestToBookAction(BOOKING);
    expect(result).toMatchObject({
      success: false,
      error:
        "The price changed. Nothing was booked. It's now $1,091.90: check the price, then press again.",
      quote: { totalCents: CODE_TOTAL, offer: { ok: true, code: "HOLIDAY" } },
    });
  });

  it("does the same for a code that stopped working, with its reason", async () => {
    m.checkMyCode.mockResolvedValue(usedUp);
    m.startInstantBookFlow.mockRejectedValue(new RuleError([offerViolation(usedUp)]));
    const result = await startInstantBookAction(BOOKING);
    expect(result).toMatchObject({
      success: false,
      error:
        "That code has been used up. Nothing was booked. It's now $1,195.89: check the price, then press again.",
      quote: { totalCents: PLAIN_TOTAL, offer: { ok: false, reason: "USED_UP" } },
    });
  });

  it("leaves any other refusal as it was", async () => {
    const taken = { code: "NOT_AVAILABLE", message: "Sea Ray isn't available then.", hard: true };
    m.runUseCase.mockRejectedValue(new RuleError([taken]));
    const result = await requestToBookAction(BOOKING);
    expect(result).toMatchObject({ success: false, error: taken.message });
    expect(result).not.toHaveProperty("quote");
  });
});
