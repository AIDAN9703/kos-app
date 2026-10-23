import { describe, expect, it } from "vitest";
import { centsToInput, inputToCents } from "./money-input";

describe("inputToCents", () => {
  it("reads dollars as whole cents", () => {
    expect(inputToCents("1250")).toBe(125_000);
    expect(inputToCents("1250.5")).toBe(125_050);
    expect(inputToCents("$1,250.05")).toBe(125_005);
    expect(inputToCents(" 0 ")).toBe(0);
    expect(inputToCents("0.99")).toBe(99);
  });

  it("is null for blanks and for what isn't an amount", () => {
    expect(inputToCents("")).toBeNull();
    expect(inputToCents("   ")).toBeNull();
    expect(inputToCents("12.345")).toBeNull();
    expect(inputToCents("-5")).toBeNull();
    expect(inputToCents("abc")).toBeNull();
    expect(inputToCents("1e3")).toBeNull();
  });
});

describe("centsToInput", () => {
  it("writes cents as a dollar amount with two decimals", () => {
    expect(centsToInput(125_050)).toBe("1250.50");
    expect(centsToInput(0)).toBe("0.00");
    expect(centsToInput(null)).toBe("");
    expect(centsToInput(undefined)).toBe("");
  });

  it("round-trips", () => {
    for (const c of [0, 1, 99, 100, 123_456, 999_999_99]) {
      expect(inputToCents(centsToInput(c))).toBe(c);
    }
  });
});
