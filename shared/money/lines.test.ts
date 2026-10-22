import { describe, expect, it } from "vitest";
import type { LineKind } from "@/shared/domain/values";
import {
  FEE_BASE_KINDS,
  discountBpsOfBase,
  feeBaseCents,
  lineSignOk,
  serviceFeeCents,
  totalBeforeCreditsCents,
  tripTotalCents,
} from "./lines";

const line = (kind: LineKind, amountCents: number) => ({ kind, amountCents });

const priced = [
  line("CHARTER", 150_000),
  line("CLEANING", 15_000),
  line("ADD_ON", 20_000),
  line("OTHER", 5_000),
  line("DISCOUNT", -19_000),
  line("SERVICE_FEE", 6_744),
  line("TAX", 3_000),
  line("REFUND_CREDIT", -10_000),
];

describe("FEE_BASE_KINDS", () => {
  it("is the charter, cleaning, add-ons, other and the discount", () => {
    expect(FEE_BASE_KINDS).toEqual(["CHARTER", "CLEANING", "ADD_ON", "OTHER", "DISCOUNT"]);
  });
});

describe("feeBaseCents", () => {
  it("is taken after the discount, without the fee, tax or refund credits", () => {
    expect(feeBaseCents(priced)).toBe(171_000);
  });

  it("is floored at 0", () => {
    expect(feeBaseCents([line("CHARTER", 10_000), line("DISCOUNT", -15_000)])).toBe(0);
    expect(feeBaseCents([])).toBe(0);
  });
});

describe("serviceFeeCents", () => {
  it("is 3.99% of the fee base, rounded half up", () => {
    expect(serviceFeeCents(171_000, 399)).toBe(6_823); // 6822.9
    expect(serviceFeeCents(100_000, 399)).toBe(3_990);
    expect(serviceFeeCents(12_345, 399)).toBe(493); // 492.5655
    expect(serviceFeeCents(12_531, 399)).toBe(500); // 499.9869
  });

  it("is lower after a discount", () => {
    const before = feeBaseCents([line("CHARTER", 200_000)]);
    const after = feeBaseCents([line("CHARTER", 200_000), line("DISCOUNT", -20_000)]);
    expect(serviceFeeCents(before, 399)).toBe(7_980);
    expect(serviceFeeCents(after, 399)).toBe(7_182);
  });

  it("is 0 at 0 bps (marketplace trips) or on nothing", () => {
    expect(serviceFeeCents(171_000, 0)).toBe(0);
    expect(serviceFeeCents(0, 399)).toBe(0);
    expect(serviceFeeCents(-500, 399)).toBe(0);
  });

  it("refuses a fractional base", () => {
    expect(() => serviceFeeCents(10.5, 399)).toThrow(RangeError);
  });
});

describe("tripTotalCents and totalBeforeCreditsCents", () => {
  it("totals every line, refund credits included", () => {
    expect(tripTotalCents(priced)).toBe(170_744);
    expect(tripTotalCents([])).toBe(0);
  });

  it("leaves the refund credits out of the total before credits, but keeps the discount", () => {
    expect(totalBeforeCreditsCents(priced)).toBe(180_744);
  });
});

describe("lineSignOk", () => {
  it("wants credits ≤ 0 and everything else ≥ 0", () => {
    expect(lineSignOk("DISCOUNT", -100)).toBe(true);
    expect(lineSignOk("DISCOUNT", 0)).toBe(true);
    expect(lineSignOk("DISCOUNT", 100)).toBe(false);
    expect(lineSignOk("REFUND_CREDIT", -1)).toBe(true);
    expect(lineSignOk("REFUND_CREDIT", 1)).toBe(false);
    for (const kind of ["CHARTER", "CLEANING", "ADD_ON", "SERVICE_FEE", "TAX", "OTHER"] as const) {
      expect(lineSignOk(kind, 0)).toBe(true);
      expect(lineSignOk(kind, 100)).toBe(true);
      expect(lineSignOk(kind, -1)).toBe(false);
    }
  });

  it("refuses a fraction", () => {
    expect(() => lineSignOk("CHARTER", 0.5)).toThrow(RangeError);
  });
});

describe("discountBpsOfBase", () => {
  it("is the discount over the base before it", () => {
    expect(discountBpsOfBase([line("CHARTER", 200_000), line("DISCOUNT", -20_000)])).toBe(1000);
    expect(
      discountBpsOfBase([
        line("CHARTER", 150_000),
        line("ADD_ON", 50_000),
        line("DISCOUNT", -25_000),
      ])
    ).toBe(1250);
    expect(discountBpsOfBase([line("CHARTER", 30_000), line("DISCOUNT", -1)])).toBe(0); // 0.33 bps
    expect(discountBpsOfBase([line("CHARTER", 30_000), line("DISCOUNT", -2)])).toBe(1); // 0.67 bps
  });

  it("ignores the fee, tax and refund credits", () => {
    expect(discountBpsOfBase(priced)).toBe(1000);
  });

  it("is 0 with no discount", () => {
    expect(discountBpsOfBase([line("CHARTER", 100_000)])).toBe(0);
    expect(discountBpsOfBase([])).toBe(0);
  });

  it("caps at 10000 when the discount takes off everything", () => {
    expect(discountBpsOfBase([line("CHARTER", 10_000), line("DISCOUNT", -10_000)])).toBe(10_000);
    expect(discountBpsOfBase([line("CHARTER", 10_000), line("DISCOUNT", -15_000)])).toBe(10_000);
    expect(discountBpsOfBase([line("DISCOUNT", -500)])).toBe(10_000);
  });
});
