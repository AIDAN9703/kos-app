import { describe, expect, it } from "vitest";
import { pastDaySchema } from "./common";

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
