import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { RuleError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import type { OfferFacts, OfferRow } from "../offer.types";
import type { OfferTrip } from "../queries/offers.reads";

/** The claim's and the removal's own steps, with the database stood in. Races are test/db/offers. */
const m = vi.hoisted(() => ({
  order: [] as string[],
  trip: null as unknown,
  terms: null as unknown,
  offer: null as unknown,
  facts: {} as Record<string, unknown>,
  asked: null as unknown,
  updateTrip: vi.fn(),
}));

vi.mock("@/features/trips/queries/trips.writes", () => ({ updateTrip: m.updateTrip }));
vi.mock("../queries/offers.reads", () => ({
  getOfferTrip: async () => m.trip,
  getTripOfferTerms: async () => m.terms,
  offerFacts: async (_q: unknown, offer: OfferRow | null, ask: OfferFacts) => {
    m.order.push("count");
    m.asked = ask;
    return {
      offer,
      used: 0,
      guest: { usedIt: false, bookedBefore: false, picked: false },
      takesCodes: true,
      charterCents: ask.charterCents,
      now: ask.now,
      ...m.facts,
    };
  },
}));
vi.mock("../queries/offers.writes", () => ({
  lockOfferByCode: async (_tx: unknown, code: string) => {
    m.order.push(`lock ${code}`);
    return m.offer;
  },
}));

const { claimOffer } = await import("./claim-offer");
const { removeOffer } = await import("./remove-offer");

const tx = { name: "tx" } as unknown as Tx;
const now = new Date("2026-12-23T15:00:00Z");
const guest: Actor = { kind: "GUEST", userId: "user-robin" };
const ctx: Ctx = { tx, actor: guest, now, after: () => {} };

const HOLIDAY = {
  id: "offer-1",
  code: "HOLIDAY",
  percentBps: 1000,
  amountCents: null,
  minCharterCents: null,
  openTo: "ANYONE",
  startsAt: new Date("2026-12-01T05:00:00Z"),
  endsAt: new Date("2027-01-05T04:59:59Z"),
  maxUses: 5,
  turnedOffAt: null,
} as OfferRow;
const TERMS = {
  offerId: "offer-1",
  code: "HOLIDAY",
  percentBps: 1000,
  amountCents: null,
  minCharterCents: null,
};
const trip = (over: Partial<OfferTrip> = {}): OfferTrip => ({
  id: "trip-1",
  customerId: "customer-robin",
  stage: "REQUESTED",
  source: "WEBSITE",
  staffUserId: null,
  offerId: null,
  paid: false,
  ...over,
});

/** The rule codes it was refused with. */
async function refusal(run: Promise<unknown>): Promise<string[]> {
  const error = await run.then(
    () => null,
    (e: unknown) => e
  );
  expect(error).toBeInstanceOf(RuleError);
  return (error as RuleError).violations.map((v) => v.code);
}

const claim = (charterCents: number | null = 100_000) =>
  claimOffer(ctx, { tripId: "trip-1", code: " holiday ", charterCents });

beforeEach(() => {
  vi.clearAllMocks();
  m.order = [];
  m.trip = trip();
  m.terms = null;
  m.offer = HOLIDAY;
  m.facts = {};
});

describe("claimOffer", () => {
  it("locks the offer, then counts, then marks the trip and returns the terms", async () => {
    expect(await claim()).toEqual(TERMS);
    expect(m.order).toEqual(["lock  holiday ", "count"]);
    expect(m.updateTrip).toHaveBeenCalledWith(tx, "trip-1", { offerId: "offer-1" });
    // Judged for the trip's own guest, on the trip itself, with ctx's clock.
    expect(m.asked).toMatchObject({
      guest: { customerId: "customer-robin" },
      trip: { id: "trip-1", source: "WEBSITE" },
      charterCents: 100_000,
      now,
    });
  });

  it("refuses with the reason and leaves the trip alone", async () => {
    m.facts = { used: 5 };
    expect(await refusal(claim())).toEqual(["OFFER_USED_UP"]);
    m.facts = { guest: { usedIt: true, bookedBefore: true, picked: false } };
    expect(await refusal(claim())).toEqual(["OFFER_ALREADY_USED"]);
    m.facts = { takesCodes: false };
    expect(await refusal(claim())).toEqual(["OFFER_NOT_ON_THIS_TRIP"]);
    m.facts = {};
    m.offer = null;
    expect(await refusal(claim())).toEqual(["OFFER_NOT_VALID"]);
    expect(m.updateTrip).not.toHaveBeenCalled();
  });

  it("speaks to the guest who books, and about them to staff", async () => {
    m.facts = { guest: { usedIt: true, bookedBefore: true, picked: false } };
    await expect(claim()).rejects.toThrow("You've already used that code.");
    const staff: Ctx = { ...ctx, actor: { kind: "STAFF", userId: "user-dana", roles: ["admin"] } };
    await expect(
      claimOffer(staff, { tripId: "trip-1", code: "HOLIDAY", charterCents: 100_000 })
    ).rejects.toThrow("That code was already used by this guest.");
  });

  it("checks the minimum only when the trip has a price", async () => {
    m.offer = { ...HOLIDAY, percentBps: null, amountCents: 20_000, minCharterCents: 200_000 };
    expect(await refusal(claim(100_000))).toEqual(["OFFER_UNDER_MINIMUM"]);
    await expect(claim(null)).resolves.toMatchObject({ amountCents: 20_000 });
  });

  it("refuses past Quoted, and once money is on the trip, without locking the offer", async () => {
    m.trip = trip({ stage: "RESERVED" });
    expect(await refusal(claim())).toEqual(["OFFER_STAGE"]);
    m.trip = trip({ stage: "QUOTED", paid: true });
    expect(await refusal(claim())).toEqual(["OFFER_PAID"]);
    expect(m.order).toEqual([]);
  });

  it("keeps the same code as it is, even over or on a booked trip", async () => {
    m.trip = trip({ stage: "RESERVED", offerId: "offer-1", paid: true });
    m.terms = TERMS;
    expect(await claim()).toEqual(TERMS);
    expect(m.order).toEqual([]);
    expect(m.updateTrip).not.toHaveBeenCalled();
  });

  it("puts another code in place of the one the trip has", async () => {
    m.trip = trip({ stage: "QUOTED", offerId: "offer-0" });
    m.terms = { ...TERMS, offerId: "offer-0", code: "SUMMER" };
    expect(await claim()).toEqual(TERMS);
    expect(m.updateTrip).toHaveBeenCalledWith(tx, "trip-1", { offerId: "offer-1" });
  });

  it("answers 404 when the trip is gone", async () => {
    m.trip = null;
    await expect(claim()).rejects.toMatchObject({ status: 404 });
  });
});

describe("removeOffer", () => {
  const remove = () => removeOffer(ctx, { tripId: "trip-1" });

  it("takes the code off and says which", async () => {
    m.trip = trip({ offerId: "offer-1" });
    m.terms = TERMS;
    expect(await remove()).toEqual({ code: "HOLIDAY" });
    expect(m.updateTrip).toHaveBeenCalledWith(tx, "trip-1", { offerId: null });
  });

  it("does nothing on a trip with no code, whatever its stage", async () => {
    m.trip = trip({ stage: "COMPLETED", paid: true });
    expect(await remove()).toBeNull();
    expect(m.updateTrip).not.toHaveBeenCalled();
  });

  it("refuses once the trip is booked or paid", async () => {
    m.terms = TERMS;
    m.trip = trip({ stage: "CONFIRMED", offerId: "offer-1" });
    expect(await refusal(remove())).toEqual(["OFFER_STAGE"]);
    m.trip = trip({ stage: "QUOTED", offerId: "offer-1", paid: true });
    expect(await refusal(remove())).toEqual(["OFFER_PAID"]);
    expect(m.updateTrip).not.toHaveBeenCalled();
  });
});
