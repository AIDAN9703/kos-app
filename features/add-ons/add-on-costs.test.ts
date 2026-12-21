import { describe, expect, it } from "vitest";
import { addOnFor, catalogSaveFor, offeredSaveFor, withoutCosts } from "./add-on-costs";

/**
 * An add-on's cost to KOS and its vendor: blank for a viewer without
 * trip:view-economics, and left out of what a viewer without
 * boat:edit-rates saves, so the stored ones stay.
 */
describe("add-on costs by permission", () => {
  const catalog = {
    id: "a1",
    name: "Cooler",
    defaultPriceCents: 4_500,
    defaultCostCents: 2_000,
    vendor: "Ice Co",
  };
  const offered = {
    id: "ba1",
    name: "Cooler",
    priceCents: 4_500,
    overrideCostCents: 1_800,
    defaultCostCents: 2_000,
    costCents: 1_800,
    vendor: "Ice Co",
  };

  it("blanks every cost and the vendor, and only those", () => {
    expect(withoutCosts(catalog)).toEqual({ ...catalog, defaultCostCents: null, vendor: null });
    expect(withoutCosts(offered)).toEqual({
      ...offered,
      overrideCostCents: null,
      defaultCostCents: null,
      costCents: null,
      vendor: null,
    });
    // A field the shape doesn't have isn't added.
    expect(withoutCosts({ id: "x", vendor: "Ice Co" })).toEqual({ id: "x", vendor: null });
  });

  it("shows the costs only with economics", () => {
    expect(addOnFor(catalog, true)).toBe(catalog);
    expect(addOnFor(catalog, false)).toMatchObject({ defaultCostCents: null, vendor: null });
    expect(addOnFor(catalog, false).defaultPriceCents).toBe(4_500);
  });

  it("leaves the cost and vendor out of a catalog save without boat:edit-rates", () => {
    const input = { name: "Cooler", defaultCostCents: null, vendor: null, isActive: true };
    expect(catalogSaveFor(input, true)).toEqual(input);
    expect(catalogSaveFor(input, false)).toEqual({ name: "Cooler", isActive: true });
    expect("defaultCostCents" in catalogSaveFor(input, false)).toBe(false);
    expect("vendor" in catalogSaveFor(input, false)).toBe(false);
  });

  it("leaves each offered add-on's cost out of a boat save without boat:edit-rates", () => {
    const assignments = [
      { id: "ba1", addOnId: "a1", priceCents: 4_500, costCents: null, isActive: true },
      { addOnId: "a2", priceCents: null, costCents: 900, isActive: true },
    ];
    expect(offeredSaveFor(assignments, true)).toEqual(assignments);
    const saved = offeredSaveFor(assignments, false);
    expect(saved).toEqual([
      { id: "ba1", addOnId: "a1", priceCents: 4_500, isActive: true },
      { addOnId: "a2", priceCents: null, isActive: true },
    ]);
    expect(saved.some((a) => "costCents" in a)).toBe(false);
  });
});
