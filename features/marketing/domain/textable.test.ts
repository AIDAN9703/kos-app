import { describe, expect, it } from "vitest";
import { isSameNumber } from "./textable";

describe("isSameNumber", () => {
  it("is the same however it's written, with or without the leading 1", () => {
    for (const other of ["+13055550123", "(305) 555-0123", "1-305-555-0123"]) {
      expect(isSameNumber("3055550123", other), other).toBe(true);
    }
    expect(isSameNumber("+13055550123", "+17865550123")).toBe(false);
  });

  it("is never the same as no number, not even two of none", () => {
    expect(isSameNumber(null, "+13055550123")).toBe(false);
    expect(isSameNumber("+13055550123", "")).toBe(false);
    expect(isSameNumber(null, null)).toBe(false);
  });
});
