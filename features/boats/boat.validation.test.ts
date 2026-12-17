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

  it("needs one of KOS's regions", () => {
    const result = createBoatSchema.safeParse({
      ...newBoat,
      ownerAccountId: OWNER,
      regionId: "paris",
    });
    expect(!result.success && result.error.flatten().fieldErrors.regionId).toEqual([
      "Pick the region",
    ]);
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
});
