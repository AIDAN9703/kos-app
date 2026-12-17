import { describe, expect, it } from "vitest";
import { z } from "zod";
import { pastDaySchema, wrongType } from "./common";

describe("pastDaySchema", () => {
  it("takes a real day that has happened", () => {
    expect(pastDaySchema.safeParse("2026-02-28").success).toBe(true);
    expect(pastDaySchema.safeParse("2024-02-29").success).toBe(true);
  });

  it("refuses a day that doesn't exist, rather than rolling it over", () => {
    for (const day of ["2026-02-30", "2025-09-31", "2025-02-29", "2026-13-01", "2026-00-10"]) {
      expect(pastDaySchema.safeParse(day).error?.issues[0].message).toBe("Pick the date");
    }
  });
});

describe("wrongType", () => {
  const guests = z
    .number({ error: wrongType("Enter the guest limit") })
    .min(1, "At least 1 guest")
    .max(50);
  const first = (schema: z.ZodType, value: unknown) =>
    schema.safeParse(value).error?.issues[0].message;

  it("answers for a value of the wrong type", () => {
    expect(first(guests, "twelve")).toBe("Enter the guest limit");
    expect(first(guests, null)).toBe("Enter the guest limit");
  });

  it("leaves a value left out as Required, unless told what to say", () => {
    expect(first(guests, undefined)).toBe("Required");
    const length = z.number({ error: wrongType("Enter the length", "Enter the length") });
    expect(first(length, undefined)).toBe("Enter the length");
  });

  it("leaves the rules after it their own messages", () => {
    expect(first(guests, 0)).toBe("At least 1 guest");
    expect(first(guests, 51)).toBe("Number must be less than or equal to 50");
  });
});
