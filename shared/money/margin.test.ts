import { describe, expect, it } from "vitest";
import { LOW_MARGIN_BPS, LOW_MARGIN_WORDS, lowMargin } from "./margin";

describe("lowMargin (PORTALS 8.5)", () => {
  it("is 8%, in the amber line's words", () => {
    expect(LOW_MARGIN_BPS).toBe(800);
    expect(LOW_MARGIN_WORDS).toBe("KOS keeps is under 8%");
  });

  it("flags 8.5's example: a $1,200-net boat at 15% with a $200 captain keeps 2.4%", () => {
    // $1,380 + $55.06 fee = $1,435.06; KOS keeps $1,435.06 − $1,200 − $200 = $35.06
    expect(lowMargin(143_506, 3_506)).toBe(true);
  });

  it("leaves 8.1's KOS-1042 alone at 14.6%", () => {
    expect(lowMargin(333_808, 48_808)).toBe(false);
  });

  it("is under 8%, so exactly 8% isn't low", () => {
    expect(lowMargin(100_000, 8_000)).toBe(false);
    expect(lowMargin(100_000, 7_999)).toBe(true);
    expect(lowMargin(100_001, 8_000)).toBe(true); // 7.99992%
  });

  it("flags a loss, and only a loss when the guest pays nothing", () => {
    expect(lowMargin(100_000, -1)).toBe(true);
    expect(lowMargin(0, 0)).toBe(false);
    expect(lowMargin(0, -100)).toBe(true);
  });

  it("refuses fractions of a cent", () => {
    expect(() => lowMargin(100.5, 8)).toThrow(RangeError);
  });
});
