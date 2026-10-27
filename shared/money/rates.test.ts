import { describe, expect, it } from "vitest";
import {
  allInFromCents,
  charterFromRates,
  guestPriceFromNet,
  suggestedNetFromPrice,
  suggestedOwnerPayCents,
  tripLength,
} from "./rates";
import type { RateFact } from "./types";

const HOUR = 3_600_000;
const at = (iso: string) => new Date(iso);
const after = (start: Date, hours: number) => new Date(start.getTime() + hours * HOUR);
const rate = (r: Partial<RateFact> & Pick<RateFact, "id" | "unit" | "quantity">): RateFact => ({
  guestPriceCents: 100_000,
  ownerNetCents: 80_000,
  isActive: true,
  ...r,
});

describe("guestPriceFromNet", () => {
  it("adds the markup and rounds up to the next $5", () => {
    expect(guestPriceFromNet(100_000, 15, 500)).toBe(115_000); // exact: no rounding
    expect(guestPriceFromNet(100_001, 15, 500)).toBe(115_500); // 115_001.15 → next $5
    expect(guestPriceFromNet(99_999, 15, 500)).toBe(115_000); // 114_998.85
    expect(guestPriceFromNet(43_478, 15, 500)).toBe(50_000); // 49_999.7
    expect(guestPriceFromNet(43_479, 15, 500)).toBe(50_500); // 50_000.85
  });

  it("matches the migration's formula", () => {
    // SCHEMA §8.4: ((net * (100 + m) + 49999) / 50000) * 500
    for (const net of [0, 1, 4_347, 43_478, 43_479, 123_456, 999_999]) {
      expect(guestPriceFromNet(net, 15, 500)).toBe(Math.floor((net * 115 + 49_999) / 50_000) * 500);
    }
  });

  it("handles the edges", () => {
    expect(guestPriceFromNet(0, 15, 500)).toBe(0);
    expect(guestPriceFromNet(1, 0, 500)).toBe(500);
    expect(guestPriceFromNet(100_000, 0, 500)).toBe(100_000);
    expect(guestPriceFromNet(100_000, 50, 500)).toBe(150_000);
    expect(guestPriceFromNet(12_345, 15, 1)).toBe(14_197); // 14_196.75 → up to the cent
    expect(guestPriceFromNet(12_345, 15, 10_000)).toBe(20_000);
  });

  it("refuses inputs it can't price", () => {
    expect(() => guestPriceFromNet(-1, 15, 500)).toThrow(/netCents must be 0 or more/);
    expect(() => guestPriceFromNet(100, 12.5, 500)).toThrow(/whole percent/);
    expect(() => guestPriceFromNet(100, -5, 500)).toThrow(/whole percent/);
    expect(() => guestPriceFromNet(100, 15, 0)).toThrow(/roundToCents must be at least 1/);
    expect(() => guestPriceFromNet(10.5, 15, 500)).toThrow(RangeError);
    expect(() => guestPriceFromNet(100, 15, 2.5)).toThrow(RangeError);
  });
});

describe("tripLength", () => {
  const start = at("2026-07-10T14:00:00Z");

  it("measures hours", () => {
    expect(tripLength(start, after(start, 4))).toEqual({
      hours: 4,
      wholeDays: null,
      wholeWeeks: null,
    });
    expect(tripLength(start, after(start, 2.5)).hours).toBe(2.5);
  });

  it("counts whole days and weeks", () => {
    expect(tripLength(start, after(start, 24))).toEqual({
      hours: 24,
      wholeDays: 1,
      wholeWeeks: null,
    });
    expect(tripLength(start, after(start, 72))).toMatchObject({ wholeDays: 3, wholeWeeks: null });
    expect(tripLength(start, after(start, 168))).toMatchObject({ wholeDays: 7, wholeWeeks: 1 });
    expect(tripLength(start, after(start, 336))).toMatchObject({ wholeDays: 14, wholeWeeks: 2 });
  });

  it("allows the hour a DST change adds or removes", () => {
    // Sat 10:00 → Sat 10:00 in New York across the November change is 169 hours.
    const sat = at("2026-10-31T14:00:00Z");
    expect(tripLength(sat, at("2026-11-07T15:00:00Z"))).toMatchObject({
      hours: 169,
      wholeDays: 7,
      wholeWeeks: 1,
    });
    // And across the March change, 167 hours.
    expect(tripLength(at("2026-03-07T15:00:00Z"), at("2026-03-14T14:00:00Z"))).toMatchObject({
      hours: 167,
      wholeWeeks: 1,
    });
    expect(tripLength(start, after(start, 23))).toMatchObject({ wholeDays: 1 });
  });

  it("allows that hour on any length of a day or more, DST change or not", () => {
    // July has no DST change, yet these still count as whole days (documented scope).
    expect(tripLength(start, after(start, 25))).toMatchObject({ wholeDays: 1 });
    expect(tripLength(start, after(start, 47))).toMatchObject({ wholeDays: 2 });
    expect(tripLength(start, after(start, 49))).toMatchObject({ wholeDays: 2 });
    expect(tripLength(start, after(start, 71))).toMatchObject({ wholeDays: 3 });
    expect(tripLength(start, after(start, 169))).toMatchObject({ wholeDays: 7, wholeWeeks: 1 });
  });

  it("isn't whole days otherwise", () => {
    expect(tripLength(start, after(start, 12)).wholeDays).toBeNull();
    expect(tripLength(start, after(start, 22)).wholeDays).toBeNull();
    expect(tripLength(start, after(start, 26)).wholeDays).toBeNull();
    expect(tripLength(start, after(start, 24.5)).wholeDays).toBeNull();
    expect(tripLength(start, start)).toEqual({ hours: 0, wholeDays: null, wholeWeeks: null });
    expect(tripLength(start, after(start, -24)).wholeDays).toBeNull();
  });
});

describe("charterFromRates", () => {
  const start = at("2026-07-10T14:00:00Z");
  const rates = [
    rate({ id: "h4", unit: "HOUR", quantity: 4, guestPriceCents: 120_000, ownerNetCents: 100_000 }),
    rate({ id: "h8", unit: "HOUR", quantity: 8, guestPriceCents: 200_000, ownerNetCents: null }),
    rate({ id: "d1", unit: "DAY", quantity: 1, guestPriceCents: 300_000, ownerNetCents: 250_000 }),
    rate({
      id: "w1",
      unit: "WEEK",
      quantity: 1,
      guestPriceCents: 1_500_000,
      ownerNetCents: 1_250_000,
    }),
  ];

  it("uses an exact HOUR rate once", () => {
    expect(charterFromRates(rates, start, after(start, 4))).toEqual({
      rateId: "h4",
      quantity: 1,
      unitCents: 120_000,
      ownerNetPerUnitCents: 100_000,
    });
    expect(charterFromRates(rates, start, after(start, 8))).toMatchObject({
      rateId: "h8",
      ownerNetPerUnitCents: null,
    });
  });

  it("uses the DAY rate once per whole day", () => {
    expect(charterFromRates(rates, start, after(start, 72))).toEqual({
      rateId: "d1",
      quantity: 3,
      unitCents: 300_000,
      ownerNetPerUnitCents: 250_000,
    });
  });

  it("uses the WEEK rate for whole weeks, ahead of the DAY rate", () => {
    expect(charterFromRates(rates, start, after(start, 168))).toMatchObject({
      rateId: "w1",
      quantity: 1,
    });
    expect(charterFromRates(rates, start, after(start, 336))).toMatchObject({
      rateId: "w1",
      quantity: 2,
    });
    expect(charterFromRates(rates, start, after(start, 240))).toMatchObject({
      rateId: "d1",
      quantity: 10,
    });
  });

  it("uses the longest rate of a unit that fits in whole multiples", () => {
    const packs = [
      rate({ id: "d1", unit: "DAY", quantity: 1 }),
      rate({ id: "d2", unit: "DAY", quantity: 2 }),
      rate({ id: "d3", unit: "DAY", quantity: 3 }),
    ];
    expect(charterFromRates(packs, start, after(start, 96))).toMatchObject({
      rateId: "d2",
      quantity: 2,
    });
    expect(charterFromRates(packs, start, after(start, 72))).toMatchObject({
      rateId: "d3",
      quantity: 1,
    });
    expect(charterFromRates(packs, start, after(start, 120))).toMatchObject({
      rateId: "d1",
      quantity: 5,
    });
  });

  it("is null when no rate fits: staff price it by hand", () => {
    expect(charterFromRates(rates, start, after(start, 5))).toBeNull();
    expect(charterFromRates(rates, start, after(start, 30))).toBeNull();
    expect(charterFromRates([rates[0]], start, after(start, 24))).toBeNull();
    expect(charterFromRates([rates[3]], start, after(start, 72))).toBeNull();
    expect(charterFromRates([], start, after(start, 4))).toBeNull();
  });

  it("skips inactive rates", () => {
    const off = [rate({ id: "h4", unit: "HOUR", quantity: 4, isActive: false })];
    expect(charterFromRates(off, start, after(start, 4))).toBeNull();
  });

  it("treats a rate of 0 as no rate (SCHEMA 10): priced by hand, or by another rate", () => {
    const zero = [rate({ id: "h4", unit: "HOUR", quantity: 4, guestPriceCents: 0 })];
    expect(charterFromRates(zero, start, after(start, 4))).toBeNull();
    const days = [
      rate({ id: "d2", unit: "DAY", quantity: 2, guestPriceCents: 0 }),
      rate({ id: "d1", unit: "DAY", quantity: 1 }),
    ];
    expect(charterFromRates(days, start, after(start, 48))).toMatchObject({
      rateId: "d1",
      quantity: 2,
    });
  });
});

describe("suggestedOwnerPayCents", () => {
  const charter = { rateId: "d1", quantity: 3, unitCents: 300_000, ownerNetPerUnitCents: 250_000 };

  it("is the net × quantity", () => {
    expect(suggestedOwnerPayCents({ isHouse: false, charter })).toBe(750_000);
  });

  it("is null for a house boat, without a charter, or without a net", () => {
    expect(suggestedOwnerPayCents({ isHouse: true, charter })).toBeNull();
    expect(suggestedOwnerPayCents({ isHouse: false, charter: null })).toBeNull();
    expect(
      suggestedOwnerPayCents({
        isHouse: false,
        charter: { ...charter, ownerNetPerUnitCents: null },
      })
    ).toBeNull();
  });
});

describe("allInFromCents", () => {
  const rates = [
    rate({ id: "h4", unit: "HOUR", quantity: 4, guestPriceCents: 120_000 }),
    rate({ id: "h2", unit: "HOUR", quantity: 2, guestPriceCents: 80_000 }),
    rate({ id: "h1", unit: "HOUR", quantity: 1, guestPriceCents: 10_000, isActive: false }),
  ];

  it("is the cheapest active rate plus cleaning, with the fee on both", () => {
    // (80_000 + 15_000) × 1.0399 = 98_790.5 → 98_791
    expect(allInFromCents({ rates, cleaningFeeCents: 15_000, serviceFeeBps: 399 })).toBe(98_791);
    expect(allInFromCents({ rates, cleaningFeeCents: null, serviceFeeBps: 399 })).toBe(83_192);
    expect(allInFromCents({ rates, cleaningFeeCents: null, serviceFeeBps: 0 })).toBe(80_000);
  });

  it("leaves out rates of 0", () => {
    const withZero = [...rates, rate({ id: "h3", unit: "HOUR", quantity: 3, guestPriceCents: 0 })];
    expect(allInFromCents({ rates: withZero, cleaningFeeCents: null, serviceFeeBps: 0 })).toBe(
      80_000
    );
    expect(
      allInFromCents({ rates: [withZero[3]], cleaningFeeCents: 15_000, serviceFeeBps: 399 })
    ).toBeNull();
  });

  it("is null without an active rate", () => {
    expect(
      allInFromCents({ rates: [rates[2]], cleaningFeeCents: 15_000, serviceFeeBps: 399 })
    ).toBeNull();
    expect(allInFromCents({ rates: [], cleaningFeeCents: null, serviceFeeBps: 399 })).toBeNull();
  });
});

describe("suggestedNetFromPrice (PORTALS 9.8)", () => {
  it("is the guest price ÷ (1 + margin), rounded down to $5", () => {
    expect(suggestedNetFromPrice(149_500, 15, 500)).toBe(130_000);
    expect(suggestedNetFromPrice(575_000, 15, 500)).toBe(500_000);
    expect(suggestedNetFromPrice(149_900, 15, 500)).toBe(130_000); // 1303.47 → 1300
    expect(suggestedNetFromPrice(100_000, 0, 500)).toBe(100_000);
    expect(suggestedNetFromPrice(0, 15, 500)).toBe(0);
  });

  it("never gives a net whose own guest price is above today's price", () => {
    for (const price of [99_500, 123_400, 276_000, 345_000, 482_995]) {
      for (const markup of [0, 10, 15, 20, 33, 50]) {
        const net = suggestedNetFromPrice(price, markup, 500);
        expect(net % 500).toBe(0);
        expect(guestPriceFromNet(net, markup, 500)).toBeLessThanOrEqual(Math.ceil(price / 500) * 500);
        expect(net * (100 + markup)).toBeLessThanOrEqual(price * 100);
      }
    }
  });

  it("refuses money that isn't whole cents, a negative price or markup, and a step under 1", () => {
    expect(() => suggestedNetFromPrice(1.5, 15, 500)).toThrow();
    expect(() => suggestedNetFromPrice(-100, 15, 500)).toThrow(RangeError);
    expect(() => suggestedNetFromPrice(100, -1, 500)).toThrow(RangeError);
    expect(() => suggestedNetFromPrice(100, 15, 0)).toThrow(RangeError);
  });
});
