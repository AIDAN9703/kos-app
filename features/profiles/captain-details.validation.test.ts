import { describe, expect, it } from "vitest";
import { localDate } from "@/shared/domain/local-time";
import { captainDetailsSchema, isLicenseDay } from "./captain-details.validation";
import { licenseExpiryAt, licenseExpiryDay } from "./captain-license";
import { promoteCaptainFormSchema } from "./promote-captain.validation";

/** Captain details (schema review 4.1): what one row of the person page may save. */

const parse = (raw: unknown) => captainDetailsSchema.safeParse(raw);
const messages = (raw: unknown) => {
  const result = parse(raw);
  return result.success ? {} : result.error.flatten().fieldErrors;
};

describe("captainDetailsSchema", () => {
  it("takes one row at a time and leaves the rest out", () => {
    expect(parse({ licenseType: "USCG Master" }).data).toEqual({ licenseType: "USCG Master" });
    expect(parse({}).data).toEqual({});
  });

  it("trims text and clears a field left empty", () => {
    expect(parse({ licenseNumber: "  ML-12345 " }).data).toEqual({ licenseNumber: "ML-12345" });
    expect(parse({ licenseType: "   " }).data).toEqual({ licenseType: null });
    expect(parse({ adminNotes: null }).data).toEqual({ adminNotes: null });
  });

  it("caps text at the Make a captain lengths", () => {
    expect(parse({ licenseType: "x".repeat(120) }).success).toBe(true);
    expect(messages({ licenseType: "x".repeat(121) }).licenseType?.[0]).toMatch(/too long/);
    expect(messages({ licenseNumber: "x".repeat(121) }).licenseNumber?.[0]).toMatch(/too long/);
    expect(parse({ adminNotes: "x".repeat(2000) }).success).toBe(true);
    expect(messages({ adminNotes: "x".repeat(2001) }).adminNotes?.[0]).toMatch(/too long/);
  });

  it("takes the expiry as a real day, or null to clear it", () => {
    expect(parse({ licenseExpiry: "2027-03-31" }).data).toEqual({ licenseExpiry: "2027-03-31" });
    expect(parse({ licenseExpiry: null }).data).toEqual({ licenseExpiry: null });
    for (const bad of [
      "2027-02-30",
      "03/31/2027",
      "2027-3-31",
      "",
      "1999-12-31",
      "2027-03-31T00:00:00Z",
    ]) {
      expect(messages({ licenseExpiry: bad }).licenseExpiry, bad).toBeDefined();
    }
  });

  it("takes max passengers as a whole number from 1 to 500", () => {
    expect(parse({ maxPassengers: 12 }).data).toEqual({ maxPassengers: 12 });
    expect(parse({ maxPassengers: null }).data).toEqual({ maxPassengers: null });
    expect(messages({ maxPassengers: 0 }).maxPassengers).toBeDefined();
    expect(messages({ maxPassengers: 6.5 }).maxPassengers).toBeDefined();
    expect(messages({ maxPassengers: 501 }).maxPassengers).toBeDefined();
    expect(messages({ maxPassengers: "12" }).maxPassengers).toBeDefined();
  });

  it("takes the trip cost in whole cents, never negative", () => {
    expect(parse({ defaultTripCostCents: 35_000 }).data).toEqual({ defaultTripCostCents: 35_000 });
    expect(parse({ defaultTripCostCents: 0 }).success).toBe(true);
    expect(parse({ defaultTripCostCents: null }).success).toBe(true);
    expect(messages({ defaultTripCostCents: -100 }).defaultTripCostCents).toBeDefined();
    expect(messages({ defaultTripCostCents: 350.5 }).defaultTripCostCents).toBeDefined();
    expect(messages({ defaultTripCostCents: 10_000_001 }).defaultTripCostCents).toBeDefined();
  });

  it("refuses fields it doesn't edit", () => {
    expect(parse({ status: "ACTIVE" }).success).toBe(false);
    expect(parse({ uscgLicensed: true, licenseType: "OUPV" }).success).toBe(false);
  });
});

describe("isLicenseDay", () => {
  it("knows real days from look-alikes", () => {
    expect(isLicenseDay("2028-02-29")).toBe(true);
    expect(isLicenseDay("2027-02-29")).toBe(false);
    expect(isLicenseDay("2027-13-01")).toBe(false);
  });
});

describe("Make a captain", () => {
  it("takes nothing at all, or notes", () => {
    expect(promoteCaptainFormSchema.safeParse({}).data).toEqual({});
    expect(promoteCaptainFormSchema.safeParse({ adminNotes: "  Knows the Keys " }).data).toEqual({
      adminNotes: "Knows the Keys",
    });
    expect(promoteCaptainFormSchema.safeParse({ adminNotes: null }).success).toBe(true);
    expect(promoteCaptainFormSchema.safeParse({ adminNotes: "x".repeat(2001) }).success).toBe(
      false
    );
  });

  it("leaves the license to Captain details: an old caller's license fields are dropped", () => {
    expect(
      promoteCaptainFormSchema.safeParse({
        uscgLicensed: true,
        licenseType: "OUPV",
        licenseExpiry: "2027-03-31",
        yearsExperience: 12,
      }).data
    ).toEqual({});
  });
});

describe("license expiry as stored", () => {
  it("reads as the day picked on every region's clock and in UTC", () => {
    for (const day of ["2027-03-31", "2026-11-01", "2027-07-04", "2026-12-31"]) {
      const at = licenseExpiryAt(day);
      expect(licenseExpiryDay(at)).toBe(day);
      // Every zone a boat can be in, the far ends included (Honolulu, Anchorage, Singapore).
      for (const zone of [
        "America/New_York",
        "America/Chicago",
        "America/Los_Angeles",
        "America/Anchorage",
        "Pacific/Honolulu",
        "Europe/Athens",
        "Asia/Singapore",
        "UTC",
      ]) {
        expect(localDate(at, zone), `${day} in ${zone}`).toBe(day);
      }
    }
  });

  it("isn't midnight UTC, which read a day early in Miami", () => {
    const at = licenseExpiryAt("2026-05-29");
    expect(at.toISOString()).toBe("2026-05-29T12:00:00.000Z");
    expect(localDate(new Date("2026-05-29T00:00:00Z"), "America/New_York")).toBe("2026-05-28");
  });

  it("isn't midday in Miami either, which read a day late in Singapore", () => {
    expect(localDate(new Date("2026-05-29T16:00:00Z"), "Asia/Singapore")).toBe("2026-05-30");
    expect(localDate(licenseExpiryAt("2026-05-29"), "Asia/Singapore")).toBe("2026-05-29");
  });
});
