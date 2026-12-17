import { describe, expect, it } from "vitest";
import { createAddOnSchema, updateAddOnSchema } from "./add-on.validation";

describe("createAddOnSchema", () => {
  it("starts a new add-on in Other, active, first in the order", () => {
    expect(createAddOnSchema.parse({ name: "Champagne" })).toEqual({
      name: "Champagne",
      category: "OTHER",
      isActive: true,
      sortOrder: 0,
    });
  });
});

describe("updateAddOnSchema", () => {
  it("changes only what it's given: a new add-on's defaults stay out of an edit", () => {
    expect(updateAddOnSchema.parse({})).toEqual({});
    expect(updateAddOnSchema.parse({ name: "Champagne" })).toEqual({ name: "Champagne" });
    expect(updateAddOnSchema.parse({ isActive: false })).toEqual({ isActive: false });
  });
});
