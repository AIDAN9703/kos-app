import { describe, expect, it } from "vitest";
import type { OfferTerms } from "@/features/offers/offer.types";
import { codeOnSource, tripCodeView } from "./trip-code";

const SAIL200: OfferTerms = {
  offerId: "offer-1",
  code: "SAIL200",
  percentBps: null,
  amountCents: 20_000,
  minCharterCents: 100_000,
};
const OWN_GUEST = { customerBrokerId: null, assignedToBroker: false, source: "WEBSITE" } as const;

const view = (o: Partial<Parameters<typeof tripCodeView>[0]> = {}) =>
  tripCodeView({
    terms: SAIL200,
    use: { code: "SAIL200", used: 3, booked: 1, maxUses: 10 },
    spent: null,
    charterCents: 120_000,
    stage: "QUOTED",
    paid: false,
    kind: OWN_GUEST,
    now: new Date("2026-12-22T15:00:00Z"),
    ...o,
  });

describe("tripCodeView", () => {
  it("has the code's terms, no warnings and an open box on a usual trip", () => {
    expect(view()).toEqual({ offer: { terms: SAIL200, warnings: [] }, offerLocked: null });
    expect(view({ terms: null, use: null })).toEqual({ offer: null, offerLocked: null });
  });

  it("warns under the minimum once there's a price, and not while there's none", () => {
    expect(view({ charterCents: 80_000 }).offer?.warnings).toEqual([
      "SAIL200 is for charters of $1,000 or more, and this one is $800. The code still comes off.",
    ]);
    expect(view({ charterCents: null }).offer?.warnings).toEqual([]);
  });

  it("warns past its limit, and only who may see the uses", () => {
    const use = { code: "SAIL200", used: 11, booked: 9, maxUses: 10 };
    expect(view({ use }).offer?.warnings).toEqual([
      "SAIL200 is past its limit: used on 11 trips, and the limit is 10.",
    ]);
    expect(view({ use: null }).offer?.warnings).toEqual([]);
  });

  it("warns, with the trip, when the guest used the code up on another", () => {
    const spent = { code: "SAIL200", reason: "ALREADY_USED", tripRef: "KOS-1042" } as const;
    expect(view({ spent }).offer?.warnings).toEqual([
      "This guest already used SAIL200 on KOS-1042. It comes off if they pay online.",
    ]);
    expect(view({ spent: { ...spent, reason: "NOT_FIRST_BOOKING" } }).offer?.warnings).toEqual([
      "SAIL200 is for a first booking, and this guest already booked KOS-1042. It comes off if they pay online.",
    ]);
  });

  it("warns when the trip became one codes aren't for", () => {
    for (const kind of [
      { ...OWN_GUEST, customerBrokerId: "broker-1" },
      { ...OWN_GUEST, assignedToBroker: true },
      { ...OWN_GUEST, source: "BOATSETTER" as const },
    ]) {
      expect(view({ kind }).offer?.warnings).toEqual([
        "SAIL200 is on this trip, but codes aren't for a broker's trips or ones from booking sites. The code still comes off.",
      ]);
    }
  });

  it("locks the box once the trip is booked, paid, or one that takes no codes", () => {
    expect(view({ stage: "RESERVED" }).offerLocked).toBe(
      "A code can only change while the trip is Requested or Quoted."
    );
    expect(view({ paid: true }).offerLocked).toBe(
      "This trip has a payment on it, so its code can't change."
    );
    const kind = { ...OWN_GUEST, assignedToBroker: true };
    expect(view({ terms: null, kind }).offerLocked).toBe("Codes can't be used on this trip.");
    // A code already on it can still be taken off.
    expect(view({ kind }).offerLocked).toBeNull();
  });
});

describe("codeOnSource", () => {
  it("warns for a broker's or a booking site's source, and nothing else", () => {
    expect(codeOnSource(SAIL200, "GOOGLE")).toEqual([]);
    for (const source of ["BROKER", "BOATSETTER"] as const) {
      expect(codeOnSource(SAIL200, source)).toMatchObject([{ code: "OFFER_SOURCE", hard: false }]);
    }
  });
});
