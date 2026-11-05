import { describe, expect, it } from "vitest";
import { categoryLabel, rateLength } from "./boat-presentation";

describe("boat words", () => {
  it("names a length", () => {
    expect(rateLength("HOUR", 4)).toBe("4 hours");
    expect(rateLength("HOUR", 6)).toBe("6 hours");
    expect(rateLength("DAY", 1)).toBe("1 day");
    expect(rateLength("WEEK", 2)).toBe("2 weeks");
  });

  it("names a category", () => {
    expect(categoryLabel("YACHT")).toBe("Yacht");
    expect(categoryLabel("JET_SKI")).toBe("Jet ski");
  });
});
