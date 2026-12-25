import { describe, expect, it } from "vitest";
import { regionIdSchema } from "@/shared/lib/validation/common";
import { regionAnswer } from "./listing-progress";
import { ANOTHER_LOCATION } from "./listing.constants";

describe("regionAnswer", () => {
  it("isn't answered before the location step is saved", () => {
    expect(regionAnswer({ regionId: null, locationLabel: null })).toBe("");
  });

  it("is another location once a place is saved with no region", () => {
    expect(regionAnswer({ regionId: null, locationLabel: "Marina Uno" })).toBe(ANOTHER_LOCATION);
  });

  it("is the region when there is one", () => {
    expect(regionAnswer({ regionId: "bahamas", locationLabel: "Marina Uno" })).toBe("bahamas");
  });

  it("never reads as a region's id", () => {
    expect(regionIdSchema.safeParse(ANOTHER_LOCATION).success).toBe(false);
  });
});
