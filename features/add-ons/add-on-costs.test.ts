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

  const ALL = { prices: true, costs: true };
  /** boat:edit-rates without seeing the costs (no role holds that today; the door asks both). */
  const PRICES_ONLY = { prices: true, costs: false };
  /** Operations: no boat:edit-rates. */
  const NONE = { prices: false, costs: false };

  it("leaves the cost and vendor out of a catalog save without boat:edit-rates, and the price", () => {
    const input = {
      name: "Cooler",
      defaultPriceCents: 3_000,
      defaultCostCents: null,
      vendor: null,
      isActive: true,
    };
    expect(catalogSaveFor(input, ALL)).toEqual(input);
    expect(catalogSaveFor(input, PRICES_ONLY)).toEqual({
      name: "Cooler",
      defaultPriceCents: 3_000,
      isActive: true,
    });
    const saved = catalogSaveFor(input, NONE);
    expect(saved).toEqual({ name: "Cooler", isActive: true });
    for (const key of ["defaultPriceCents", "defaultCostCents", "vendor"]) {
      expect(key in saved).toBe(false);
    }
    // A field the form left out isn't added.
    const patch: { name: string; defaultPriceCents?: number } = { name: "Cooler" };
    expect("defaultPriceCents" in catalogSaveFor(patch, ALL)).toBe(false);
  });

  it("leaves each offered add-on's cost, and without boat:edit-rates its price, out of a boat save", () => {
    const assignments = [
      {
        id: "ba1",
        addOnId: "a1",
        priceCents: 4_500,
        costCents: null,
        isComplimentary: false,
        isActive: true,
      },
      { addOnId: "a2", priceCents: null, costCents: 900, isComplimentary: true, isActive: true },
    ];
    expect(offeredSaveFor(assignments, ALL)).toEqual(assignments);
    expect(offeredSaveFor(assignments, PRICES_ONLY)).toEqual([
      { id: "ba1", addOnId: "a1", priceCents: 4_500, isComplimentary: false, isActive: true },
      { addOnId: "a2", priceCents: null, isComplimentary: true, isActive: true },
    ]);
    const saved = offeredSaveFor(assignments, NONE);
    expect(saved).toEqual([
      { id: "ba1", addOnId: "a1", isActive: true },
      { addOnId: "a2", isActive: true },
    ]);
    expect(saved.some((a) => "priceCents" in a || "isComplimentary" in a || "costCents" in a)).toBe(
      false
    );
  });
});
