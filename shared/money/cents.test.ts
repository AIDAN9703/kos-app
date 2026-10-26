import { describe, expect, it } from "vitest";
import {
  assertCents,
  ceilToStep,
  formatBps,
  formatCents,
  mulBps,
  mulRatio,
  percentOf,
  splitProportionally,
  sumCents,
} from "./cents";

describe("assertCents", () => {
  it("passes whole cents through", () => {
    expect(assertCents(0)).toBe(0);
    expect(assertCents(-125)).toBe(-125);
    expect(assertCents(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it.each([1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    "refuses %s",
    (n) => {
      expect(() => assertCents(n, "price")).toThrow(/price must be whole cents/);
    }
  );
});

describe("mulBps", () => {
  it("rounds half up", () => {
    expect(mulBps(10_000, 399)).toBe(399);
    expect(mulBps(12_345, 399)).toBe(493); // 492.5655
    expect(mulBps(50, 5000)).toBe(25);
    expect(mulBps(1, 5000)).toBe(1); // 0.5 → 1
    expect(mulBps(3, 5000)).toBe(2); // 1.5 → 2
    expect(mulBps(12_531, 399)).toBe(500); // 499.9869
    expect(mulBps(12_406, 399)).toBe(495); // 494.9994
  });

  it("rounds a negative tie toward +∞", () => {
    expect(mulBps(-1, 5000)).toBe(0); // −0.5 → 0
    expect(mulBps(-3, 5000)).toBe(-1); // −1.5 → −1
    expect(mulBps(-12_345, 399)).toBe(-493);
  });

  it("is exact where floats aren't", () => {
    // 9e15 × 399 overflows a double's integers; BigInt keeps it exact.
    expect(mulBps(9_000_000_000_000_000, 399)).toBe(359_100_000_000_000);
    expect(mulBps(0, 399)).toBe(0);
  });

  it("refuses fractions", () => {
    expect(() => mulBps(1.5, 399)).toThrow(RangeError);
    expect(() => mulBps(100, 39.9)).toThrow(/bps must be a whole number/);
  });
});

describe("mulRatio", () => {
  it("rounds half up", () => {
    expect(mulRatio(100_000, 1, 3)).toBe(33_333);
    expect(mulRatio(100_000, 2, 3)).toBe(66_667);
    expect(mulRatio(5, 1, 2)).toBe(3);
    expect(mulRatio(-5, 1, 2)).toBe(-2);
  });

  it("needs a positive denominator", () => {
    expect(() => mulRatio(100, 1, 0)).toThrow(/den must be more than 0/);
    expect(() => mulRatio(100, 1, -2)).toThrow(/den must be more than 0/);
  });

  it("refuses fractions", () => {
    expect(() => mulRatio(1.5, 1, 2)).toThrow(RangeError);
    expect(() => mulRatio(1, 1.5, 2)).toThrow(RangeError);
  });

  it("refuses a result that isn't safe", () => {
    expect(() => mulRatio(Number.MAX_SAFE_INTEGER, 2, 1)).toThrow(/result must be whole cents/);
  });
});

describe("ceilToStep", () => {
  it("rounds up to the next step", () => {
    expect(ceilToStep(12_301, 500)).toBe(12_500);
    expect(ceilToStep(12_500, 500)).toBe(12_500);
    expect(ceilToStep(0, 500)).toBe(0);
    expect(ceilToStep(1, 500)).toBe(500);
    expect(ceilToStep(-1, 500)).toBe(0);
    expect(ceilToStep(-501, 500)).toBe(-500);
    expect(ceilToStep(777, 1)).toBe(777);
  });

  it("needs a step of at least 1", () => {
    expect(() => ceilToStep(100, 0)).toThrow(/step must be at least 1/);
    expect(() => ceilToStep(100, 2.5)).toThrow(RangeError);
  });
});

describe("sumCents", () => {
  it("adds whole cents", () => {
    expect(sumCents([])).toBe(0);
    expect(sumCents([100, -25, 1])).toBe(76);
  });

  it("refuses a fraction anywhere", () => {
    expect(() => sumCents([100, 0.5])).toThrow(RangeError);
  });

  it("refuses a sum that isn't safe", () => {
    expect(() => sumCents([Number.MAX_SAFE_INTEGER, 1])).toThrow(/sum must be whole cents/);
  });
});

describe("splitProportionally", () => {
  it("always sums to the total", () => {
    expect(splitProportionally(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(splitProportionally(10_000, [30_000, 10_000])).toEqual([7500, 2500]);
    expect(splitProportionally(7, [2, 3, 5])).toEqual([1, 2, 4]); // 1.4, 2.1, 3.5
  });

  it("gives the leftover cents to the largest remainders, the earlier one on a tie", () => {
    expect(splitProportionally(1, [1, 1])).toEqual([1, 0]);
    expect(splitProportionally(2, [1, 3, 3])).toEqual([0, 1, 1]); // .29, .86, .86
    expect(splitProportionally(5, [1, 2])).toEqual([2, 3]); // 1.67, 3.33
  });

  it("gives nothing to a weight of 0", () => {
    expect(splitProportionally(99, [0, 5, 0])).toEqual([0, 99, 0]);
  });

  it("splits a negative total as the negative of its absolute value", () => {
    expect(splitProportionally(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
    expect(splitProportionally(-1, [1, 1])).toEqual([-1, 0]);
    expect(Object.is(splitProportionally(-1, [1, 1])[1], 0)).toBe(true);
  });

  it("splits 0 into zeros, even with no weight", () => {
    expect(splitProportionally(0, [3, 4])).toEqual([0, 0]);
    expect(splitProportionally(0, [0, 0])).toEqual([0, 0]);
    expect(splitProportionally(0, [])).toEqual([]);
  });

  it("refuses weights it can't split by", () => {
    expect(() => splitProportionally(10, [])).toThrow(/all 0/);
    expect(() => splitProportionally(10, [0, 0])).toThrow(/all 0/);
    expect(() => splitProportionally(10, [5, -1])).toThrow(/weight 1 must be 0 or more/);
    expect(() => splitProportionally(10, [0.5])).toThrow(RangeError);
  });

  it("is exact for big amounts", () => {
    const parts = splitProportionally(Number.MAX_SAFE_INTEGER, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe("formatCents", () => {
  it("shows dollars and cents", () => {
    expect(formatCents(123_450)).toBe("$1,234.50");
    expect(formatCents(5)).toBe("$0.05");
    expect(formatCents(0)).toBe("$0.00");
    expect(formatCents(100_000_000)).toBe("$1,000,000.00");
  });

  it("puts the minus sign first", () => {
    expect(formatCents(-1250)).toBe("-$12.50");
  });

  it("drops .00 from whole dollars on request", () => {
    expect(formatCents(50_000, { showZeroCents: false })).toBe("$500");
    expect(formatCents(50_050, { showZeroCents: false })).toBe("$500.50");
    expect(formatCents(50_000, { showZeroCents: true, currency: "USD" })).toBe("$500.00");
  });

  it("is exact at the largest safe amount", () => {
    expect(formatCents(Number.MAX_SAFE_INTEGER)).toBe("$90,071,992,547,409.91");
  });

  it("refuses fractions", () => {
    expect(() => formatCents(1.5)).toThrow(RangeError);
  });
});

describe("formatBps", () => {
  it("drops zeros a percent doesn't need", () => {
    expect(formatBps(5000)).toBe("50%");
    expect(formatBps(399)).toBe("3.99%");
    expect(formatBps(1250)).toBe("12.5%");
    expect(formatBps(1205)).toBe("12.05%");
    expect(formatBps(0)).toBe("0%");
  });

  it("refuses fractions of a basis point", () => {
    expect(() => formatBps(12.5)).toThrow(RangeError);
  });
});

describe("percentOf", () => {
  it("is a share to a tenth of a percent, half up (PORTALS 8.1, 8.4, 8.5)", () => {
    expect(percentOf(48_808, 333_808)).toBe("14.6%");
    expect(percentOf(288_808, 333_808)).toBe("86.5%");
    expect(percentOf(3_506, 143_506)).toBe("2.4%");
    expect(percentOf(1_000, 10_000)).toBe("10%");
    expect(percentOf(5, 1_000)).toBe("0.5%"); // 0.5% exactly
    expect(percentOf(1, 2_000)).toBe("0.1%"); // 0.05% rounds half up
  });

  it("shows a loss below 0, and no share of nothing", () => {
    expect(percentOf(-3_506, 143_506)).toBe("-2.4%");
    expect(percentOf(100, 0)).toBeNull();
    expect(percentOf(100, -5)).toBeNull();
  });
});
