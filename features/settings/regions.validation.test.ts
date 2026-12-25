import { describe, expect, it } from "vitest";
import { isTimezone, saveRegionSchema, setRegionActiveSchema } from "./regions.validation";

describe("isTimezone", () => {
  it("takes a place's zone, and never a bare offset or a word", () => {
    for (const ok of ["America/New_York", "Europe/Athens", "America/Argentina/Buenos_Aires"]) {
      expect(isTimezone(ok)).toBe(true);
    }
    for (const bad of [
      "",
      "EST",
      "UTC",
      "+02:00",
      "Etc/GMT+5",
      "Mars/Olympus",
      "America/New York",
    ]) {
      expect(isTimezone(bad)).toBe(false);
    }
  });
});

describe("saveRegionSchema", () => {
  const region = {
    regionId: null,
    name: " Bahamas ",
    timezone: "America/Nassau",
    seasonFrom: null,
    seasonTo: null,
  };

  it("trims the name, and takes a season with both months or neither", () => {
    expect(saveRegionSchema.parse(region).name).toBe("Bahamas");
    expect(saveRegionSchema.safeParse({ ...region, seasonFrom: 11, seasonTo: 4 }).success).toBe(
      true
    );
    expect(saveRegionSchema.safeParse({ ...region, seasonFrom: 11 }).success).toBe(false);
    expect(saveRegionSchema.safeParse({ ...region, seasonFrom: 0, seasonTo: 4 }).success).toBe(
      false
    );
  });

  it("refuses an id that isn't a slug", () => {
    expect(
      setRegionActiveSchema.safeParse({ regionId: "dominican-republic", active: true }).success
    ).toBe(true);
    for (const regionId of ["Miami", "a b", "-x", "x--y", "a".repeat(61)]) {
      expect(setRegionActiveSchema.safeParse({ regionId, active: true }).success).toBe(false);
    }
  });
});
