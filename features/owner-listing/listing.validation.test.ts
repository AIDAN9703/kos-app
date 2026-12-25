import { describe, expect, it } from "vitest";
import { stepSchemas } from "./listing.validation";

const place = { locationLabel: "Marina Uno, Springfield", dockInfo: "", parkingInfo: "" };
const messagesFor = (r: ReturnType<typeof stepSchemas.location.safeParse>, field: string) =>
  r.success ? [] : r.error.issues.filter((i) => i.path[0] === field).map((i) => i.message);

describe("the location step", () => {
  it("needs a region or Another location: a blank or missing answer is refused", () => {
    for (const input of [{ ...place, regionId: "" }, place]) {
      expect(messagesFor(stepSchemas.location.safeParse(input), "regionId")).toEqual([
        "Pick a region, or Another location",
      ]);
    }
  });

  it("takes any region's id, and null for another location", () => {
    for (const regionId of ["miami", "dominican-republic", "a-region-added-later", null]) {
      expect(stepSchemas.location.parse({ ...place, regionId }).regionId).toBe(regionId);
    }
    expect(stepSchemas.location.safeParse({ ...place, regionId: "Not an id" }).success).toBe(false);
  });

  it("keeps the picked point, and has none for a place typed in", () => {
    const point = { lat: 25.05, lng: -77.35 };
    const parse = (o: object) => stepSchemas.location.parse({ ...place, regionId: null, ...o });
    expect(parse({ locationCoordinates: point }).locationCoordinates).toEqual(point);
    expect(parse({ locationCoordinates: null }).locationCoordinates).toBeNull();
    expect(parse({}).locationCoordinates).toBeNull();
    expect(
      stepSchemas.location.safeParse({
        ...place,
        regionId: null,
        locationCoordinates: { lat: 95, lng: 0 },
      }).success
    ).toBe(false);
  });
});

describe("the documents step's insurance date", () => {
  const day = (insuranceExpiry?: unknown) =>
    stepSchemas.documents.safeParse({ hullId: "", insuranceExpiry });

  it("stays a calendar day; blank clears it and left out keeps it", () => {
    expect(day("2027-03-31").data?.insuranceExpiry).toBe("2027-03-31");
    expect(day("").data?.insuranceExpiry).toBeNull();
    expect(day(null).data?.insuranceExpiry).toBeNull();
    expect(day().data?.insuranceExpiry).toBeUndefined();
  });

  it("refuses a day that isn't real, or a year half typed", () => {
    for (const value of ["2027-02-30", "0027-03-31", "03/31/2027"]) {
      expect(day(value).error?.issues.map((i) => i.message)).toEqual(["Check the date"]);
    }
  });
});
