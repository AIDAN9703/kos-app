import { describe, expect, it } from "vitest";
import { createBoatSchema, updateBoatSchema } from "./boat.validation";

const OWNER = "7a1c2e64-3f0b-4c39-9d8e-1b2a3c4d5e6f";

const newBoat = {
  name: "Lady Grey",
  category: "YACHT",
  lengthFt: 52,
  capacity: 12,
  regionId: "miami",
};

function ownerErrors(raw: unknown) {
  const result = createBoatSchema.safeParse(raw);
  return result.success ? null : (result.error.flatten().fieldErrors.ownerAccountId ?? null);
}

describe("createBoatSchema", () => {
  it("refuses a new boat with no owner, with a message that says so", () => {
    expect(ownerErrors(newBoat)).toEqual(["Choose the boat's owner."]);
    expect(ownerErrors({ ...newBoat, ownerAccountId: "" })).toEqual(["Choose the boat's owner."]);
    expect(ownerErrors({ ...newBoat, ownerAccountId: null })).toEqual(["Choose the boat's owner."]);
  });

  it("takes a new boat with an owner", () => {
    expect(createBoatSchema.safeParse({ ...newBoat, ownerAccountId: OWNER }).success).toBe(true);
  });

  it("needs a region, any staff have added (createBoat checks it's there)", () => {
    const withRegion = (regionId: unknown) =>
      createBoatSchema.safeParse({ ...newBoat, ownerAccountId: OWNER, regionId });
    expect(withRegion("dominican-republic").success).toBe(true);
    for (const none of [undefined, null, "", "Miami Beach"]) {
      const result = withRegion(none);
      expect(!result.success && result.error.flatten().fieldErrors.regionId?.[0]).toBe(
        "Pick a region."
      );
    }
  });
});

describe("updateBoatSchema", () => {
  it("leaves an existing boat's owner alone (it moves on the owner's page)", () => {
    const result = updateBoatSchema.safeParse({ name: "Lady Grey", ownerAccountId: OWNER });
    expect(result.success).toBe(true);
    expect(result.success && "ownerAccountId" in result.data).toBe(false);
  });

  it("changes only what it's given: a new boat's defaults stay out of an edit", () => {
    expect(updateBoatSchema.parse({})).toEqual({});
    expect(updateBoatSchema.parse({ name: "Lady Grey" })).toEqual({ name: "Lady Grey" });
    expect(updateBoatSchema.parse({ featured: true })).toEqual({ featured: true });
  });

  it("saves boarding details and parking, blank as none", () => {
    expect(
      updateBoatSchema.parse({ dockInfo: " Slip C-14, gate code 4471 ", parkingInfo: "  " })
    ).toEqual({ dockInfo: "Slip C-14, gate code 4471", parkingInfo: null });
    expect(updateBoatSchema.safeParse({ dockInfo: "x".repeat(501) }).success).toBe(false);
  });

  it("saves a location that only says there is none as none", () => {
    expect(updateBoatSchema.parse({ locationLabel: "N/A" })).toEqual({ locationLabel: null });
    expect(updateBoatSchema.parse({ locationLabel: null })).toEqual({ locationLabel: null });
    expect(updateBoatSchema.parse({ locationLabel: "Miami Beach Marina " })).toEqual({
      locationLabel: "Miami Beach Marina",
    });
  });
});
