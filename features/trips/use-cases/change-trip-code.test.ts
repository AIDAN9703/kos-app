import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OfferTerms } from "@/features/offers/offer.types";
import type { Ctx } from "@/shared/lib/use-case";
import type { DraftLine } from "../domain/pricing";
import type { TripLineRow } from "../trip.types";

/** A trip's code changed by itself, on the real pricing, with the queries stood in. */
const m = vi.hoisted(() => ({
  lines: [] as unknown[],
  tripEvent: vi.fn(),
  changeTripOffer: vi.fn(),
  writePricedLines: vi.fn(),
  requireStaffOrSystem: vi.fn(),
  assertMayChangeTrip: vi.fn(),
}));

vi.mock("../queries/trips.writes", () => ({
  lockTrip: async () => ({ id: "trip-1", offerId: null, serviceFeeBps: 399 }),
}));
vi.mock("../queries/trip-boats.writes", () => ({ lockTripBoats: vi.fn() }));
vi.mock("../queries/trip-boats.reads", () => ({
  getTripBoats: async () => [{ id: "tb1", boatName: "Sea Ray" }],
}));
vi.mock("../queries/trip-lines.reads", () => ({ getLines: async () => m.lines }));
vi.mock("./trip-helpers", () => ({
  assertMayChangeTrip: m.assertMayChangeTrip,
  assertVisible: vi.fn(),
  requireStaffOrSystem: m.requireStaffOrSystem,
  tripEvent: m.tripEvent,
}));
vi.mock("./trip-pricing", async () => ({
  priceInputFromLines: (await import("./price-boats")).priceInputFromLines,
  changeTripOffer: m.changeTripOffer,
  offerChangeSummary: () => "Code: HOLIDAY added",
  writePricedLines: m.writePricedLines,
}));

const { changeTripCode } = await import("./change-trip-code");

const ctx = {
  tx: {},
  actor: { kind: "STAFF", userId: "admin-1", roles: ["admin"] },
  now: new Date("2026-12-23T15:00:00Z"),
  after: () => undefined,
} as unknown as Ctx;
const HOLIDAY: OfferTerms = {
  offerId: "offer-1",
  code: "HOLIDAY",
  percentBps: 1_000,
  amountCents: null,
  minCharterCents: null,
};
const ADDED = { added: "HOLIDAY", removed: null };
const line = (kind: TripLineRow["kind"], amountCents: number, tripBoatId: string | null = null) =>
  ({
    kind,
    label: kind,
    quantity: 1,
    unitCents: amountCents,
    amountCents,
    tripBoatId,
    addOnId: null,
    kosCostCents: null,
    vendor: null,
    rateId: null,
    offerId: null,
  }) as TripLineRow;

const change = (offerCode: string | null) => changeTripCode(ctx, { tripId: "trip-1", offerCode });

beforeEach(() => {
  vi.clearAllMocks();
  m.lines = [];
  m.changeTripOffer.mockResolvedValue({ offer: HOLIDAY, change: ADDED });
});

describe("changeTripCode", () => {
  it("changes an unpriced trip's code without a price, a minimum check or lines", async () => {
    await change("HOLIDAY");
    const [, , typed, charterCents] = m.changeTripOffer.mock.calls[0];
    expect(typed).toBe("HOLIDAY");
    expect(charterCents()).toBeNull();
    expect(m.writePricedLines).not.toHaveBeenCalled();
    expect(m.tripEvent).toHaveBeenCalledWith(ctx, "trip-1", {
      type: "trip.details_changed",
      summary: "Code: HOLIDAY added",
      data: { offer: ADDED },
    });
  });

  it("drafts a priced trip's lines again around it, with every other amount kept", async () => {
    // A second boat with no price yet doesn't stop it.
    m.lines = [line("CHARTER", 100_000, "tb1"), line("DISCOUNT", -5_000), line("OTHER", 2_000)];
    await change("HOLIDAY");
    expect(m.changeTripOffer.mock.calls[0][3]()).toBe(100_000);
    const [, , lines, o] = m.writePricedLines.mock.calls[0];
    expect((lines as DraftLine[]).map((l) => [l.kind, l.unitCents, l.offerId])).toEqual(
      expect.arrayContaining([
        ["CHARTER", 100_000, null],
        ["DISCOUNT", -10_000, "offer-1"],
        ["DISCOUNT", -5_000, null],
        ["OTHER", 2_000, null],
      ])
    );
    expect(o).toMatchObject({ offer: ADDED });
    expect(m.tripEvent).not.toHaveBeenCalled();
  });

  it("writes nothing when the trip has that code already", async () => {
    m.changeTripOffer.mockResolvedValue({ offer: HOLIDAY, change: null });
    await change("HOLIDAY");
    expect(m.writePricedLines).not.toHaveBeenCalled();
    expect(m.tripEvent).not.toHaveBeenCalled();
  });

  it("needs what pricing the trip needs, before the code is touched", async () => {
    await change(null);
    expect(m.requireStaffOrSystem).toHaveBeenCalledWith(ctx, { trip: ["price"] });
    m.assertMayChangeTrip.mockImplementationOnce(() => {
      throw new Error("Not yours.");
    });
    m.changeTripOffer.mockClear();
    await expect(change(null)).rejects.toThrow("Not yours.");
    expect(m.changeTripOffer).not.toHaveBeenCalled();
  });
});
