import { describe, expect, it } from "vitest";
import type { OfferTerms } from "@/features/offers/offer.types";
import { RuleError } from "@/shared/lib/errors";
import type { RateFact } from "@/shared/money";
import type { BoatRuleFacts } from "../domain/boat-rules";
import { draftLines } from "../domain/pricing";
import type { TripBoatRow, TripLineRow } from "../trip.types";
import {
  boatsToRedraft,
  offerWarnings,
  priceBoats,
  priceInputFromLines,
  pricingWarnings,
  type PricingBoat,
} from "./price-boats";

const START = new Date("2026-07-04T14:00:00Z");
const hours = (h: number) => new Date(START.getTime() + h * 3_600_000);

const rate = (r: Partial<RateFact>): RateFact => ({
  id: "rate-4h",
  unit: "HOUR",
  quantity: 4,
  guestPriceCents: 100_000,
  ownerNetCents: 80_000,
  isActive: true,
  ...r,
});

function boat(
  id: string,
  o: {
    name?: string;
    house?: boolean;
    rates?: RateFact[];
    cleaningFeeCents?: number | null;
    ownerPayCents?: number | null;
    ownerPaySetByUserId?: string | null;
    ownerPaySetAt?: Date | null;
    ends?: number;
  } = {}
): PricingBoat {
  const row = {
    id,
    tripId: "trip-1",
    boatId: `boat-${id}`,
    ownerAccountId: "owner-1",
    startsAt: START,
    endsAt: hours(o.ends ?? 4),
    guestCount: 6,
    pickupLocation: null,
    ownerPayCents: o.ownerPayCents ?? null,
    ownerPaySetAt:
      o.ownerPaySetAt !== undefined ? o.ownerPaySetAt : o.ownerPayCents == null ? null : START,
    ownerPaySetByUserId: o.ownerPaySetByUserId ?? null,
    ownerPayReleasedAt: null,
    ownerPayReleasedByUserId: null,
    captainUserId: null,
    captainCostCents: null,
    ownerConfirmedAt: null,
    ownerConfirmedByUserId: null,
    ownerConfirmationNote: null,
    ownerAskedAt: null,
    ownerAnswerDueAt: null,
    ownerDeclinedAt: null,
    ownerDeclineReason: null,
    ownerAnsweredVia: null,
    removedAt: null,
    removedByUserId: null,
    removedReason: null,
    sortOrder: 0,
    createdAt: START,
    updatedAt: START,
  } satisfies TripBoatRow;
  const facts = {
    boatId: row.boatId,
    name: o.name ?? "Sea Ray",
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
    ownerIsHouse: o.house ?? false,
    markupPercent: 15,
    cleaningFeeCents: o.cleaningFeeCents === undefined ? 15_000 : o.cleaningFeeCents,
    rates: o.rates ?? [rate({})],
  } satisfies BoatRuleFacts;
  return { row, boatName: facts.name, ownerIsHouse: facts.ownerIsHouse, facts };
}

let n = 0;
function line(l: Partial<TripLineRow> & Pick<TripLineRow, "kind" | "unitCents">): TripLineRow {
  const quantity = l.quantity ?? 1;
  return {
    id: `line-${++n}`,
    tripId: "trip-1",
    tripBoatId: null,
    label: l.kind,
    quantity,
    amountCents: l.unitCents * quantity,
    addOnId: null,
    kosCostCents: null,
    vendor: null,
    rateId: null,
    refundId: null,
    offerId: null,
    sortOrder: n,
    createdByUserId: null,
    createdAt: START,
    updatedAt: START,
    ...l,
  };
}

const FEE = 399;
const kinds = (lines: { kind: string; unitCents: number; quantity: number }[]) =>
  lines.map((l) => [l.kind, l.unitCents * l.quantity]);

describe("priceBoats", () => {
  it("prices a new boat from its rate: charter, cleaning, the fee, owner pay from the net", () => {
    const r = priceBoats([boat("tb1")], [], { boats: [], addOns: [], offer: null }, FEE);
    expect(kinds(r.lines)).toEqual([
      ["CHARTER", 100_000],
      ["CLEANING", 15_000],
      ["SERVICE_FEE", 4_589],
    ]);
    expect(r.lines[0]).toMatchObject({
      label: "Charter · Sea Ray",
      rateId: "rate-4h",
      tripBoatId: "tb1",
    });
    expect(r.boats).toEqual([{ tripBoatId: "tb1", ownerPay: { cents: 80_000, byHand: false } }]);
  });

  it("takes a hand price, with no rate behind it", () => {
    const r = priceBoats(
      [boat("tb1")],
      [],
      {
        boats: [
          { tripBoatId: "tb1", charterUnitCents: 50_000, charterQuantity: 2, cleaningCents: null },
        ],
        addOns: [],
        offer: null,
      },
      FEE
    );
    expect(kinds(r.lines)).toEqual([
      ["CHARTER", 100_000],
      ["SERVICE_FEE", 3_990],
    ]);
    expect(r.lines[0]).toMatchObject({ quantity: 2, unitCents: 50_000, rateId: null });
    // Owner pay still follows the rate's net for the length (rule 11.1).
    expect(r.boats[0]).toEqual({ tripBoatId: "tb1", ownerPay: { cents: 80_000, byHand: false } });
  });

  it("keeps the current charter and cleaning when nothing is asked", () => {
    const current = [
      line({ kind: "CHARTER", unitCents: 90_000, tripBoatId: "tb1", rateId: "old-rate" }),
      line({ kind: "CLEANING", unitCents: 10_000, tripBoatId: "tb1" }),
      line({ kind: "DISCOUNT", unitCents: -5_000 }),
      line({ kind: "SERVICE_FEE", unitCents: 3_791 }),
    ];
    const r = priceBoats([boat("tb1")], current, { boats: [], addOns: [], offer: null }, FEE);
    expect(kinds(r.lines)).toEqual([
      ["CHARTER", 90_000],
      ["CLEANING", 10_000],
      ["DISCOUNT", -5_000],
      ["SERVICE_FEE", 3_791],
    ]);
    expect(r.lines[0]).toMatchObject({ kind: "CHARTER", rateId: "old-rate" });
  });

  it("goes back to the rate with useRate, and a given discount replaces the current one", () => {
    const current = [
      line({ kind: "CHARTER", unitCents: 90_000, tripBoatId: "tb1" }),
      line({ kind: "DISCOUNT", unitCents: -5_000 }),
    ];
    const r = priceBoats(
      [boat("tb1", { cleaningFeeCents: null })],
      current,
      { boats: [{ tripBoatId: "tb1", useRate: true }], addOns: [], offer: null, discountCents: 0 },
      FEE
    );
    expect(kinds(r.lines)).toEqual([
      ["CHARTER", 100_000],
      ["SERVICE_FEE", 3_990],
    ]);
  });

  it("refuses a boat with no price: no rate for the length, or useRate false with no charter", () => {
    const noRate = boat("tb1", { ends: 5 });
    expect(() => priceBoats([noRate], [], { boats: [], addOns: [], offer: null }, FEE)).toThrow(
      RuleError
    );
    expect(() =>
      priceBoats(
        [boat("tb1")],
        [],
        { boats: [{ tripBoatId: "tb1", useRate: false }], addOns: [], offer: null },
        FEE
      )
    ).toThrow(/enter its price/);
    try {
      priceBoats([noRate], [], { boats: [], addOns: [], offer: null }, FEE);
    } catch (e) {
      expect((e as RuleError).violations.map((v) => v.code)).toEqual(["NO_PRICE"]);
    }
  });

  it("holds a broker to the rate card, and leaves a length with no rate to the team", () => {
    const typed = (b: PricingBoat, charterUnitCents?: number, rateCardFloor = true) =>
      priceBoats(
        [b],
        [],
        {
          boats: charterUnitCents === undefined ? [] : [{ tripBoatId: "tb1", charterUnitCents }],
          addOns: [],
          offer: null,
        },
        FEE,
        { rateCardFloor }
      );
    // Four hours: the rate is $1,000.
    expect(() => typed(boat("tb1"), 90_000)).toThrow(
      "The charter for Sea Ray can't go under $1,000.00: only an admin can price it lower."
    );
    expect(kinds(typed(boat("tb1"), 120_000).lines)[0]).toEqual(["CHARTER", 120_000]);
    // Five hours has no rate: no price at all from a broker, typed or not.
    const noRate = boat("tb1", { ends: 5 });
    const teamOnly = "Sea Ray has no rate for a trip this long: only an admin can price it.";
    expect(() => typed(noRate, 1_000_000)).toThrow(teamOnly);
    expect(() => typed(noRate)).toThrow(teamOnly);
    // The team types what they like.
    expect(kinds(typed(noRate, 100, false).lines)[0]).toEqual(["CHARTER", 100]);
  });

  it("never gives a house boat owner pay, and keeps owner pay staff set by hand", () => {
    const house = boat("tb1", { house: true });
    expect(
      priceBoats([house], [], { boats: [], addOns: [], offer: null }, FEE).boats[0].ownerPay
    ).toBeNull();
    expect(() =>
      priceBoats(
        [house],
        [],
        { boats: [{ tripBoatId: "tb1", ownerPayCents: 10_000 }], addOns: [], offer: null },
        FEE
      )
    ).toThrow(/no owner pay/);
    const byHand = boat("tb1", { ownerPayCents: 70_000, ownerPaySetByUserId: "admin-1" });
    expect(
      priceBoats([byHand], [], { boats: [], addOns: [], offer: null }, FEE).boats[0].ownerPay
    ).toBeNull();
    const same = boat("tb1", { ownerPayCents: 80_000 });
    expect(
      priceBoats([same], [], { boats: [], addOns: [], offer: null }, FEE).boats[0].ownerPay
    ).toBeNull();
    expect(
      priceBoats(
        [byHand],
        [],
        { boats: [{ tripBoatId: "tb1", ownerPayCents: 75_000 }], addOns: [], offer: null },
        FEE
      ).boats[0].ownerPay
    ).toEqual({ cents: 75_000, byHand: true });
  });

  it("fills owner pay from rates only while it was never set", () => {
    // Set from rates before (no set-by), or migrated by hand (no set-by either): kept.
    const fromRates = boat("tb1", { ownerPayCents: 70_000 });
    expect(
      priceBoats([fromRates], [], { boats: [], addOns: [], offer: null }, FEE).boats[0].ownerPay
    ).toBeNull();
    // Cleared by a person: that's a decision too.
    const cleared = boat("tb1", { ownerPayCents: null, ownerPaySetAt: START });
    expect(
      priceBoats([cleared], [], { boats: [], addOns: [], offer: null }, FEE).boats[0].ownerPay
    ).toBeNull();
    // Never set: filled from the net.
    expect(
      priceBoats([boat("tb1")], [], { boats: [], addOns: [], offer: null }, FEE).boats[0].ownerPay
    ).toEqual({ cents: 80_000, byHand: false });
  });

  it("leaves owner pay alone when the rate has no net", () => {
    const b = boat("tb1", { rates: [rate({ ownerNetCents: null })] });
    expect(
      priceBoats([b], [], { boats: [], addOns: [], offer: null }, FEE).boats[0].ownerPay
    ).toBeNull();
  });

  it("puts add-ons and other lines in, and keeps tax", () => {
    const current = [
      line({ kind: "CHARTER", unitCents: 100_000, tripBoatId: "tb1" }),
      line({ kind: "OTHER", unitCents: 2_500, label: "Late return" }),
      line({ kind: "TAX", unitCents: 700, label: "Tax" }),
    ];
    const r = priceBoats(
      [boat("tb1", { cleaningFeeCents: null })],
      current,
      {
        boats: [],
        addOns: [
          {
            tripBoatId: "tb1",
            addOnId: "ice",
            label: "Ice",
            quantity: 2,
            unitCents: 1_000,
            kosCostCents: 600,
            vendor: "Ice Co",
          },
        ],
        offer: null,
      },
      FEE
    );
    expect(kinds(r.lines)).toEqual([
      ["CHARTER", 100_000],
      ["ADD_ON", 2_000],
      ["OTHER", 2_500],
      ["SERVICE_FEE", 4_170],
      ["TAX", 700],
    ]);
    const given = priceBoats(
      [boat("tb1", { cleaningFeeCents: null })],
      current,
      { boats: [], addOns: [], offer: null, other: [] },
      FEE
    );
    expect(kinds(given.lines)).toEqual([
      ["CHARTER", 100_000],
      ["SERVICE_FEE", 3_990],
      ["TAX", 700],
    ]);
  });

  it("charges no fee on a marketplace trip (0 bps)", () => {
    const r = priceBoats([boat("tb1")], [], { boats: [], addOns: [], offer: null }, 0);
    expect(r.lines.map((l) => l.kind)).toEqual(["CHARTER", "CLEANING"]);
  });
});

describe("priceInputFromLines", () => {
  it("redrafts the same amounts, with the service fee rebuilt", () => {
    const lines = [
      line({
        kind: "CHARTER",
        unitCents: 50_000,
        quantity: 2,
        tripBoatId: "tb1",
        rateId: "r1",
        label: "Charter: Old name",
      }),
      line({ kind: "CLEANING", unitCents: 15_000, tripBoatId: "tb1" }),
      line({ kind: "CHARTER", unitCents: 60_000, tripBoatId: "tb2" }),
      line({
        kind: "ADD_ON",
        unitCents: 1_000,
        quantity: 3,
        tripBoatId: "tb2",
        addOnId: "ice",
        kosCostCents: 900,
        vendor: "V",
      }),
      line({
        kind: "OTHER",
        unitCents: 4_000,
        tripBoatId: "tb-removed",
        label: "Kept from Boat X",
      }),
      line({ kind: "DISCOUNT", unitCents: -10_000 }),
      line({ kind: "SERVICE_FEE", unitCents: 1 }),
      line({ kind: "REFUND_CREDIT", unitCents: -2_000, refundId: "refund-1" }),
    ];
    const input = priceInputFromLines(
      lines,
      new Map([
        ["tb1", "Sea Ray"],
        ["tb2", "Azimut"],
      ]),
      FEE,
      null
    );
    expect(input.discountCents).toBe(10_000);
    const drafted = draftLines(input);
    expect(kinds(drafted)).toEqual([
      ["CHARTER", 100_000],
      ["CLEANING", 15_000],
      ["CHARTER", 60_000],
      ["ADD_ON", 3_000],
      ["OTHER", 4_000],
      ["DISCOUNT", -10_000],
      ["SERVICE_FEE", 6_863],
    ]);
    expect(drafted[0]).toMatchObject({ label: "Charter · Sea Ray", quantity: 2, rateId: "r1" });
    expect(drafted[3]).toMatchObject({
      addOnId: "ice",
      kosCostCents: 900,
      vendor: "V",
      quantity: 3,
    });
    expect(drafted[4]).toMatchObject({ tripBoatId: "tb-removed", label: "Kept from Boat X" });
  });

  it("merges a boat's several charter lines", () => {
    const lines = [
      line({ kind: "CHARTER", unitCents: 50_000, tripBoatId: "tb1" }),
      line({ kind: "CHARTER", unitCents: 20_000, tripBoatId: "tb1" }),
    ];
    const input = priceInputFromLines(lines, new Map(), FEE, null);
    expect(input.boats).toEqual([
      {
        tripBoatId: "tb1",
        boatName: "Boat",
        charter: { unitCents: 70_000, quantity: 1, rateId: null },
        cleaningCents: null,
      },
    ]);
    expect(input.addOns).toEqual([]);
    expect(input.discountCents).toBe(0);
  });
});

describe("boatsToRedraft", () => {
  it("keeps the priced boats and the ones asked for, so an unpriced boat with no rate can't fail the edit", () => {
    const priced = boat("tb1");
    const unpriced = boat("tb2", { ends: 5 }); // no rate for 5 hours
    const added = boat("tb3");
    const current = [line({ kind: "CHARTER", unitCents: 90_000, tripBoatId: "tb1" })];
    const boats = boatsToRedraft([priced, unpriced, added], current, ["tb3"]);
    expect(boats.map((b) => b.row.id)).toEqual(["tb1", "tb3"]);
    expect(() =>
      priceBoats([priced, unpriced, added], current, { boats: [], addOns: [], offer: null }, FEE)
    ).toThrow(RuleError);
    expect(
      kinds(priceBoats(boats, current, { boats: [], addOns: [], offer: null }, FEE).lines)
    ).toEqual([
      ["CHARTER", 90_000],
      ["CHARTER", 100_000],
      ["CLEANING", 15_000],
      ["SERVICE_FEE", 8_180],
    ]);
  });
});

describe("pricingWarnings", () => {
  it("warns when a boat's owner pay is more than its charter", () => {
    const b = boat("tb1", { ownerPayCents: 120_000 });
    const lines = draftLines({
      boats: [
        {
          tripBoatId: "tb1",
          boatName: "Sea Ray",
          charter: { unitCents: 100_000, quantity: 1, rateId: null },
          cleaningCents: null,
        },
      ],
      addOns: [],
      offer: null,
      discountCents: 0,
      other: [],
      tax: [],
      serviceFeeBps: FEE,
    });
    expect(pricingWarnings([b], lines, new Map()).map((w) => [w.code, w.hard])).toEqual([
      ["OWNER_PAY_OVER_CHARTER", false],
    ]);
    expect(pricingWarnings([b], lines, new Map([["tb1", 100_000]]))).toEqual([]);
    expect(pricingWarnings([b], lines, new Map([["tb1", null]]))).toEqual([]);
  });
});

describe("a code on the trip", () => {
  const holiday: OfferTerms = {
    offerId: "offer-1",
    code: "HOLIDAY",
    percentBps: 1_000,
    amountCents: null,
    minCharterCents: null,
  };
  const off200: OfferTerms = {
    offerId: "offer-2",
    code: "SAIL200",
    percentBps: null,
    amountCents: 20_000,
    minCharterCents: 100_000,
  };
  const codeLine = (unitCents: number, offerId = "offer-1") =>
    line({ kind: "DISCOUNT", unitCents, offerId, label: "HOLIDAY: 10% off the charter" });
  const lines = (r: { lines: { kind: string; unitCents: number; offerId: string | null }[] }) =>
    r.lines.map((l) => [l.kind, l.unitCents, l.offerId]);

  it("is never read back as a hand discount", () => {
    const current = [
      line({ kind: "CHARTER", unitCents: 100_000, tripBoatId: "tb1" }),
      codeLine(-10_000),
      line({ kind: "DISCOUNT", unitCents: -5_000 }),
    ];
    const keep = priceInputFromLines(current, new Map([["tb1", "Sea Ray"]]), FEE, holiday);
    expect(keep.discountCents).toBe(5_000);
    expect(keep.offer).toBe(holiday);
    // The code gone from the trip: its old line goes too, and only the hand discount stays.
    expect(priceInputFromLines(current, new Map(), FEE, null)).toMatchObject({
      discountCents: 5_000,
      offer: null,
    });
  });

  it("comes out the same each time the lines are rebuilt, beside a hand discount", () => {
    const boats = [boat("tb1", { cleaningFeeCents: null })];
    const spec = { boats: [], addOns: [], offer: holiday };
    const first = priceBoats(boats, [], { ...spec, discountCents: 5_000 }, FEE);
    expect(lines(first)).toEqual([
      ["CHARTER", 100_000, null],
      ["DISCOUNT", -10_000, "offer-1"],
      ["DISCOUNT", -5_000, null],
      ["SERVICE_FEE", 3_392, null], // 85_000 × 3.99% = 3391.5
    ]);
    const saved = first.lines.map((l) => line({ ...l, refundId: null }));
    expect(priceBoats(boats, saved, spec, FEE).lines).toEqual(first.lines);
  });

  it("follows the charter: a new price, another boat added", () => {
    const current = [
      line({ kind: "CHARTER", unitCents: 100_000, tripBoatId: "tb1" }),
      codeLine(-10_000),
    ];
    const dearer = priceBoats(
      [boat("tb1", { cleaningFeeCents: null })],
      current,
      { boats: [{ tripBoatId: "tb1", charterUnitCents: 150_000 }], addOns: [], offer: holiday },
      FEE
    );
    expect(lines(dearer)[1]).toEqual(["DISCOUNT", -15_000, "offer-1"]);
    const two = priceBoats(
      [boat("tb1", { cleaningFeeCents: null }), boat("tb2")],
      current,
      { boats: [], addOns: [], offer: holiday },
      FEE
    );
    // 10% of both charters, never of the second boat's cleaning.
    expect(lines(two)).toContainEqual(["DISCOUNT", -20_000, "offer-1"]);
  });

  it("changes nothing on a trip without one", () => {
    const current = [
      line({ kind: "CHARTER", unitCents: 100_000, tripBoatId: "tb1" }),
      line({ kind: "CLEANING", unitCents: 15_000, tripBoatId: "tb1" }),
      line({ kind: "DISCOUNT", unitCents: -10_000 }),
      line({ kind: "SERVICE_FEE", unitCents: 4_190 }),
    ];
    const kept = priceBoats([boat("tb1")], current, { boats: [], addOns: [], offer: null }, FEE);
    expect(lines(kept)).toEqual(current.map((l) => [l.kind, l.unitCents, null]));
    expect(offerWarnings(null, current, kept.lines)).toEqual([]);
  });

  describe("the warning under its minimum", () => {
    const priced = (charterUnitCents: number) =>
      priceBoats(
        [boat("tb1")],
        [],
        { boats: [{ tripBoatId: "tb1", charterUnitCents }], addOns: [], offer: off200 },
        FEE
      ).lines;
    const was = (charterCents: number) => [
      line({ kind: "CHARTER", unitCents: charterCents, tripBoatId: "tb1" }),
      codeLine(-20_000, "offer-2"),
    ];

    it("comes with the first price of a request that waited for one", () => {
      expect(offerWarnings(off200, [], priced(80_000))).toEqual([
        {
          code: "OFFER_MINIMUM",
          message:
            "SAIL200 is for charters of $1,000 or more, and this one is $800. The code still comes off.",
          hard: false,
        },
      ]);
      expect(offerWarnings(off200, [], priced(100_000))).toEqual([]);
    });

    it("comes when a new charter goes under it, and isn't asked twice for the same one", () => {
      expect(offerWarnings(off200, was(120_000), priced(80_000))).toHaveLength(1);
      expect(offerWarnings(off200, was(80_000), priced(80_000))).toEqual([]);
      expect(offerWarnings(off200, was(80_000), priced(70_000))).toHaveLength(1);
    });
  });
});
