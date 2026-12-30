import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OfferTerms } from "@/features/offers/offer.types";
import type { Ctx } from "@/shared/lib/use-case";
import type { BoatRuleFacts } from "../domain/boat-rules";
import type { DraftLine } from "../domain/pricing";
import type { GuestTripInput } from "../trip.types";
import type { PricingBoat } from "./price-boats";

/**
 * A guest's booking (createGuestTrip) with the real pricing: the total they were shown is the
 * total they get, with or without a code, or nothing is booked. The queries are faked.
 */
const m = vi.hoisted(() => ({
  getBoatRuleFacts: vi.fn(),
  loadPricingBoats: vi.fn(),
  writePricedLines: vi.fn(),
  writePricedBoats: vi.fn(),
  resolveAddOns: vi.fn(),
  claimOffer: vi.fn(),
  tripEvent: vi.fn(),
  insertTrip: vi.fn(),
}));

vi.mock("@/features/app-settings/queries/policy.reads", () => ({
  getPolicy: async () => ({ serviceFeeBps: 399, depositBps: 5_000, balanceDueDays: 14 }),
}));
vi.mock("@/features/availability/queries/busy-time.reads", () => ({
  findBusyConflicts: async () => [],
}));
vi.mock("@/features/availability/queries/imported-events.reads", () => ({
  findImportClashes: async () => [],
}));
vi.mock("@/features/customers/use-cases/customer-for-guest", () => ({
  customerForGuest: async () => ({ id: "customer-1", name: "Robin" }),
}));
vi.mock("@/features/customers/use-cases/phone-customer-from-account", () => ({
  phoneCustomerFromAccount: async (_ctx: unknown, input: { customer: unknown }) => input.customer,
}));
vi.mock("@/features/customers/use-cases/record-consent", () => ({ recordConsent: vi.fn() }));
vi.mock("@/features/offers/use-cases/claim-offer", () => ({ claimOffer: m.claimOffer }));
vi.mock("@/features/pipeline/use-cases/assignee", () => ({ assigneeForNew: async () => null }));
vi.mock("@/features/settings/use-cases/region-guard", () => ({ assertRegionTakesNew: vi.fn() }));
vi.mock("../queries/trip-boats.reads", () => ({ getBoatRuleFacts: m.getBoatRuleFacts }));
vi.mock("../queries/trip-boats.writes", () => ({
  insertTripBoat: async () => ({ id: "tb1" }),
}));
vi.mock("../queries/trips.writes", () => ({
  insertTrip: m.insertTrip,
  recordTermsAccepted: vi.fn(),
}));
vi.mock("./trip-helpers", () => ({ tripEvent: m.tripEvent }));
vi.mock("./trip-pricing", async () => ({
  priceBoats: (await import("./price-boats")).priceBoats,
  loadPricingBoats: m.loadPricingBoats,
  resolveAddOns: m.resolveAddOns,
  writePricedBoats: m.writePricedBoats,
  writePricedLines: m.writePricedLines,
}));

const { createGuestTrip } = await import("./new-trip");
const { offerViolation } = await import("@/features/offers/domain/offer-rules");
const { RuleError } = await import("@/shared/lib/errors");

const NOW = new Date("2026-12-22T15:00:00Z");
const START = new Date("2027-01-10T15:00:00Z");
const hours = (h: number) => new Date(START.getTime() + h * 3_600_000);
const HOLIDAY: OfferTerms = {
  offerId: "offer-1",
  code: "HOLIDAY",
  percentBps: 1_000,
  amountCents: null,
  minCharterCents: null,
};

/** $1,000 for four hours, $150 cleaning. */
const FACTS: BoatRuleFacts = {
  boatId: "boat-1",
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
  rates: [
    {
      id: "rate-4h",
      unit: "HOUR",
      quantity: 4,
      guestPriceCents: 100_000,
      ownerNetCents: 80_000,
      isActive: true,
    },
  ],
};
/** ($1,000 + $150) and the 3.99% fee. */
const PLAIN_TOTAL = 119_589;
/** ($1,000 − $100 + $150) and the fee. */
const CODE_TOTAL = 109_190;

function ctxOf(): Ctx {
  return {
    tx: {} as Ctx["tx"],
    actor: { kind: "GUEST", userId: "guest-1" } as Ctx["actor"],
    now: NOW,
    after: () => undefined,
  };
}

const book = (o: Partial<GuestTripInput> = {}, length = 4) =>
  createGuestTrip(
    ctxOf(),
    {
      boat: { boatId: "boat-1", startsAt: START, endsAt: hours(length), guestCount: 6 },
      addOns: [],
      terms: { ip: null, userAgent: null },
      expectedTotalCents: PLAIN_TOTAL,
      ...o,
    },
    { stage: "REQUESTED", bookedVia: "REQUEST", instantBook: false, checkAvailability: true }
  );

const written = () =>
  (m.writePricedLines.mock.calls[0][2] as DraftLine[]).map((l) => [
    l.kind,
    l.unitCents * l.quantity,
    l.offerId,
  ]);

beforeEach(() => {
  vi.clearAllMocks();
  m.getBoatRuleFacts.mockResolvedValue(new Map([["boat-1", FACTS]]));
  m.insertTrip.mockResolvedValue({ id: "trip-1", number: 7 });
  m.resolveAddOns.mockResolvedValue([]);
  m.claimOffer.mockResolvedValue(HOLIDAY);
  m.loadPricingBoats.mockResolvedValue([
    {
      row: {
        id: "tb1",
        boatId: "boat-1",
        startsAt: START,
        endsAt: hours(4),
        ownerPayCents: null,
        ownerPaySetAt: null,
      },
      boatName: "Sea Ray",
      ownerIsHouse: false,
      facts: FACTS,
    } as unknown as PricingBoat,
  ]);
});

describe("a guest's booking without a code", () => {
  it("is priced as it always was, and never asks about offers", async () => {
    const made = await book();
    expect(made).toMatchObject({ tripId: "trip-1", priced: true, offerCode: null });
    expect(written()).toEqual([
      ["CHARTER", 100_000, null],
      ["CLEANING", 15_000, null],
      ["SERVICE_FEE", 4_589, null],
    ]);
    expect(m.claimOffer).not.toHaveBeenCalled();
    expect(m.tripEvent.mock.calls[0][2].summary).toBe("Request to book: Sea Ray");
  });

  it("isn't booked at a total the guest wasn't shown", async () => {
    const error = await book({ expectedTotalCents: PLAIN_TOTAL - 1 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RuleError);
    expect((error as InstanceType<typeof RuleError>).violations).toMatchObject([
      { code: "PRICE_CHANGED", hard: true },
    ]);
    expect(m.writePricedLines).not.toHaveBeenCalled();
  });
});

describe("a guest's booking with a code", () => {
  it("claims it against the charter, writes its line, and says so", async () => {
    const made = await book({ offerCode: "holiday", expectedTotalCents: CODE_TOTAL });
    expect(m.claimOffer).toHaveBeenCalledWith(expect.anything(), {
      tripId: "trip-1",
      code: "holiday",
      charterCents: 100_000,
    });
    expect(written()).toEqual([
      ["CHARTER", 100_000, null],
      ["CLEANING", 15_000, null],
      ["DISCOUNT", -10_000, "offer-1"],
      ["SERVICE_FEE", 4_190, null],
    ]);
    expect(m.writePricedLines.mock.calls[0][3]).toMatchObject({
      offer: { added: "HOLIDAY", removed: null },
    });
    expect(made.offerCode).toBe("HOLIDAY");
    expect(m.tripEvent.mock.calls[0][2].summary).toBe("Request to book: Sea Ray with HOLIDAY");
  });

  it("isn't booked at the full price when the code stopped working: its reason comes back", async () => {
    m.claimOffer.mockRejectedValue(
      new RuleError([offerViolation({ reason: "USED_UP", message: "That code has been used up." })])
    );
    await expect(book({ offerCode: "HOLIDAY", expectedTotalCents: CODE_TOTAL })).rejects.toThrow(
      "That code has been used up."
    );
    expect(m.writePricedLines).not.toHaveBeenCalled();
  });

  it("isn't booked when the page showed the price without it", async () => {
    await expect(book({ offerCode: "HOLIDAY", expectedTotalCents: PLAIN_TOTAL })).rejects.toThrow(
      "It's now $1,091.90"
    );
  });
});

describe("a length with no rate", () => {
  it("keeps the code as a claim, with no charter to check its minimum on and no lines", async () => {
    const made = await book({ offerCode: "HOLIDAY", expectedTotalCents: 0 }, 5);
    expect(m.claimOffer).toHaveBeenCalledWith(expect.anything(), {
      tripId: "trip-1",
      code: "HOLIDAY",
      charterCents: null,
    });
    expect(made).toMatchObject({ priced: false, offerCode: "HOLIDAY" });
    expect(m.writePricedLines).not.toHaveBeenCalled();
  });

  it("isn't sent when the guest was shown a price", async () => {
    await expect(book({ expectedTotalCents: PLAIN_TOTAL }, 5)).rejects.toThrow(
      "We'll price this length for you"
    );
  });
});
