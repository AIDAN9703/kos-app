import { describe, expect, it } from "vitest";
import { InvalidFields } from "@/shared/lib/errors";
import {
  centsInput,
  priceFromNet,
  rateLengthLabel,
  rateUnit,
  setByStaff,
  wholeNumber,
} from "./rate-inputs";

describe("rate inputs", () => {
  it("works the guest price out from the net at the boat's markup, rounded up to $5", () => {
    // $400 net + 15% = $460.00, already a multiple of $5
    expect(priceFromNet(40_000, 15, 500)).toBe(46_000);
    // $401 net + 15% = $461.15 → $465
    expect(priceFromNet(40_100, 15, 500)).toBe(46_500);
    expect(priceFromNet(null, 15, 500)).toBeNull();
  });

  it("counts a typed price as set by staff, even one equal to what the net gives", () => {
    // $400 net + 15% = $460: staff typing $460 still fixes it (3.4)
    expect(setByStaff(46_000, 40_000)).toBe(true);
    expect(setByStaff(45_000, 40_000)).toBe(true);
    // Left out: it follows the net
    expect(setByStaff(null, 40_000)).toBe(false);
    // No net (a house boat): the price is staff's
    expect(setByStaff(45_000, null)).toBe(true);
  });

  it("names a length", () => {
    expect(rateLengthLabel("HOUR", 4)).toBe("4 hours");
    expect(rateLengthLabel("DAY", 1)).toBe("1 day");
    expect(rateLengthLabel("WEEK", 2)).toBe("2 weeks");
  });

  it("refuses what isn't a whole number in range, on the field", () => {
    expect(wholeNumber(4, "q", { min: 1 }, "A length")).toBe(4);
    expect(() => wholeNumber(0, "q", { min: 1 }, "A length")).toThrow(InvalidFields);
    expect(() => wholeNumber(51, "m", { min: 0, max: 50 }, "The markup")).toThrow(
      "Please check the highlighted fields."
    );
    const error = (() => {
      try {
        centsInput(12.5, "rates.0.ownerNetCents", "The owner's net");
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(InvalidFields);
    expect((error as InvalidFields).fieldErrors).toEqual({
      "rates.0.ownerNetCents": ["The owner's net must be a whole number, 0 or more."],
    });
    expect(() => rateUnit("MONTH", "unit")).toThrow(InvalidFields);
    expect(rateUnit("DAY", "unit")).toBe("DAY");
  });
});
