import { describe, expect, it } from "vitest";
import { RuleError } from "@/shared/lib/errors";
import { tripTotalCents } from "@/shared/money/lines";
import { discountOverLimit, draftLines, type PriceInput } from "./pricing";

const input = (i: Partial<PriceInput> = {}): PriceInput => ({
  boats: [
    {
      tripBoatId: "tb1",
      boatName: "Azimut 55",
      charter: { unitCents: 120_000, quantity: 1, rateId: "h4" },
      cleaningCents: 15_000,
    },
  ],
  addOns: [],
  discountCents: 0,
  other: [],
  tax: [],
  serviceFeeBps: 399,
  ...i,
});
const amounts = (lines: ReturnType<typeof draftLines>) =>
  lines.map((l) => ({ amountCents: l.unitCents * l.quantity }));

describe("draftLines", () => {
  it("prices one boat: charter, cleaning and the service fee", () => {
    expect(draftLines(input())).toEqual([
      {
        kind: "CHARTER",
        label: "Charter · Azimut 55",
        quantity: 1,
        unitCents: 120_000,
        tripBoatId: "tb1",
        addOnId: null,
        kosCostCents: null,
        vendor: null,
        rateId: "h4",
        sortOrder: 0,
      },
      {
        kind: "CLEANING",
        label: "Cleaning · Azimut 55",
        quantity: 1,
        unitCents: 15_000,
        tripBoatId: "tb1",
        addOnId: null,
        kosCostCents: null,
        vendor: null,
        rateId: null,
        sortOrder: 1,
      },
      {
        kind: "SERVICE_FEE",
        label: "Service fee",
        quantity: 1,
        unitCents: 5_387, // 135_000 × 3.99% = 5386.5 → up
        tripBoatId: null,
        addOnId: null,
        kosCostCents: null,
        vendor: null,
        rateId: null,
        sortOrder: 2,
      },
    ]);
  });

  it("prices everything in reading order, with the fee after the discount", () => {
    const lines = draftLines(
      input({
        boats: [
          {
            tripBoatId: "tb1",
            boatName: "Azimut 55",
            charter: { unitCents: 300_000, quantity: 3, rateId: "d1" },
            cleaningCents: 15_000,
          },
          {
            tripBoatId: "tb2",
            boatName: "Sea Ray 40",
            charter: { unitCents: 80_000, quantity: 1, rateId: null },
            cleaningCents: null,
          },
        ],
        addOns: [
          {
            tripBoatId: "tb1",
            addOnId: "ao1",
            label: "Catering for 10",
            quantity: 10,
            unitCents: 4_500,
            kosCostCents: 30_000,
            vendor: "Chef Ana",
          },
          {
            tripBoatId: null,
            addOnId: null,
            label: "Balloons",
            quantity: 1,
            unitCents: 6_000,
            kosCostCents: null,
            vendor: null,
          },
        ],
        other: [{ tripBoatId: "tb2", label: "Extra hour", cents: 20_000 }],
        discountCents: 50_000,
        tax: [{ label: "Sales tax", cents: 7_000 }],
      })
    );
    expect(
      lines.map((l) => [l.kind, l.label, l.quantity, l.unitCents, l.tripBoatId, l.sortOrder])
    ).toEqual([
      ["CHARTER", "Charter · Azimut 55", 3, 300_000, "tb1", 0],
      ["CLEANING", "Cleaning · Azimut 55", 1, 15_000, "tb1", 1],
      ["CHARTER", "Charter · Sea Ray 40", 1, 80_000, "tb2", 2],
      ["ADD_ON", "Catering for 10", 10, 4_500, "tb1", 3],
      ["ADD_ON", "Balloons", 1, 6_000, null, 4],
      ["OTHER", "Extra hour", 1, 20_000, "tb2", 5],
      ["DISCOUNT", "Discount", 1, -50_000, null, 6],
      // fee base = 900_000 + 15_000 + 80_000 + 45_000 + 6_000 + 20_000 − 50_000 = 1_016_000
      ["SERVICE_FEE", "Service fee", 1, 40_538, null, 7],
      ["TAX", "Sales tax", 1, 7_000, null, 8],
    ]);
    expect(lines[3]).toMatchObject({ addOnId: "ao1", kosCostCents: 30_000, vendor: "Chef Ana" });
    expect(tripTotalCents(amounts(lines))).toBe(1_063_538);
  });

  it("has exactly one service fee, and none when it comes to 0", () => {
    expect(draftLines(input()).filter((l) => l.kind === "SERVICE_FEE")).toHaveLength(1);
    expect(draftLines(input({ serviceFeeBps: 0 })).some((l) => l.kind === "SERVICE_FEE")).toBe(
      false
    );
    const free = input({
      boats: [
        {
          tripBoatId: "tb1",
          boatName: "Comp",
          charter: { unitCents: 0, quantity: 1, rateId: null },
          cleaningCents: 0,
        },
      ],
    });
    expect(draftLines(free).map((l) => l.kind)).toEqual(["CHARTER"]);
    expect(
      draftLines(input({ discountCents: 135_000 })).some((l) => l.kind === "SERVICE_FEE")
    ).toBe(false);
  });

  it("takes a discount up to everything it comes off, and no more", () => {
    // The base before the discount: charter 120_000 + cleaning 15_000.
    const all = draftLines(input({ discountCents: 135_000, tax: [{ label: "Tax", cents: 700 }] }));
    expect(all.map((l) => l.kind)).toEqual(["CHARTER", "CLEANING", "DISCOUNT", "TAX"]);
    expect(tripTotalCents(amounts(all))).toBe(700);
    const over = () => draftLines(input({ discountCents: 135_001 }));
    expect(over).toThrow(RuleError);
    expect(over).toThrow(
      expect.objectContaining({
        message: "The discount of $1,350.01 is more than the $1,350.00 it comes off.",
        violations: [{ code: "DISCOUNT_OVER_PRICE", message: expect.any(String), hard: true }],
      })
    );
  });

  it("counts add-ons and other lines in what a discount comes off, but not tax", () => {
    const priced = input({
      addOns: [
        {
          tripBoatId: null,
          addOnId: "ao1",
          label: "Chef",
          quantity: 2,
          unitCents: 10_000,
          kosCostCents: null,
          vendor: null,
        },
      ],
      other: [{ tripBoatId: null, label: "Fuel", cents: 5_000 }],
      tax: [{ label: "Tax", cents: 50_000 }],
    });
    expect(() => draftLines({ ...priced, discountCents: 160_000 })).not.toThrow();
    expect(() => draftLines({ ...priced, discountCents: 160_001 })).toThrow(RuleError);
  });

  it("leaves out a cleaning fee of 0 and a discount of 0", () => {
    const lines = draftLines(input({ boats: [{ ...input().boats[0], cleaningCents: 0 }] }));
    expect(lines.map((l) => l.kind)).toEqual(["CHARTER", "SERVICE_FEE"]);
  });

  it("refuses lines the database would refuse", () => {
    expect(() => draftLines(input({ discountCents: -5 }))).toThrow(
      /discountCents must be 0 or more/
    );
    expect(() =>
      draftLines(input({ other: [{ tripBoatId: null, label: "Oops", cents: -100 }] }))
    ).toThrow(/OTHER line/);
    expect(() =>
      draftLines(
        input({
          addOns: [
            {
              tripBoatId: null,
              addOnId: null,
              label: "Zero",
              quantity: 0,
              unitCents: 100,
              kosCostCents: null,
              vendor: null,
            },
          ],
        })
      )
    ).toThrow(/quantity/);
    expect(() =>
      draftLines(
        input({
          addOns: [
            {
              tripBoatId: null,
              addOnId: null,
              label: "Half",
              quantity: 1.5,
              unitCents: 100,
              kosCostCents: null,
              vendor: null,
            },
          ],
        })
      )
    ).toThrow(/quantity/);
    expect(() =>
      draftLines(
        input({
          addOns: [
            {
              tripBoatId: null,
              addOnId: null,
              label: "Cost",
              quantity: 1,
              unitCents: 100,
              kosCostCents: -1,
              vendor: null,
            },
          ],
        })
      )
    ).toThrow(/kosCostCents/);
    expect(() => draftLines(input({ tax: [{ label: "Tax", cents: -1 }] }))).toThrow(/TAX line/);
    expect(() =>
      draftLines(
        input({
          boats: [{ ...input().boats[0], charter: { unitCents: 10.5, quantity: 1, rateId: null } }],
        })
      )
    ).toThrow(RangeError);
  });
});

describe("discountOverLimit", () => {
  const priced = (discount: number) =>
    draftLines(
      input({
        boats: [
          {
            tripBoatId: "tb1",
            boatName: "Azimut 55",
            charter: { unitCents: 180_000, quantity: 1, rateId: null },
            cleaningCents: 20_000,
          },
        ],
        discountCents: discount,
      })
    );

  it("allows a discount up to the limit of the base before the discount", () => {
    expect(discountOverLimit(priced(0), 1000)).toBe(false);
    expect(discountOverLimit(priced(20_000), 1000)).toBe(false); // exactly 10% of 200_000
  });

  it("flags a discount over it, by a single cent", () => {
    expect(discountOverLimit(priced(20_001), 1000)).toBe(true);
    expect(discountOverLimit(priced(20_001), 2000)).toBe(false);
  });

  it("ignores the fee and tax in the base", () => {
    const lines = [
      { kind: "CHARTER" as const, unitCents: 100_000, quantity: 1 },
      { kind: "SERVICE_FEE" as const, unitCents: 50_000, quantity: 1 },
      { kind: "TAX" as const, unitCents: 50_000, quantity: 1 },
      { kind: "DISCOUNT" as const, unitCents: -10_001, quantity: 1 },
    ];
    expect(discountOverLimit(lines, 1000)).toBe(true);
  });

  it("flags any discount on nothing", () => {
    expect(discountOverLimit([{ kind: "DISCOUNT", unitCents: -1, quantity: 1 }], 10_000)).toBe(
      true
    );
  });
});
