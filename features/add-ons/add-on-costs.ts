/**
 * What an add-on costs KOS and who KOS buys it from are KOS's economics
 * (staff roles spec, money behind money permissions 4 and 10): a viewer
 * without trip:view-economics gets them blank, from every door and server
 * action that returns an add-on, and a viewer without boat:edit-rates can't
 * change them. Pure: the add-on and boat doors share it.
 */

/** The cost and vendor fields any add-on shape may carry. */
interface CostFields {
  costCents?: number | null;
  overrideCostCents?: number | null;
  defaultCostCents?: number | null;
  vendor?: string | null;
}

const COST_KEYS = ["costCents", "overrideCostCents", "defaultCostCents", "vendor"] as const;

/** The add-on with every cost and vendor field it has blanked (null), the rest as it is. */
export function withoutCosts<T extends CostFields>(row: T): T {
  const out: T = { ...row };
  for (const key of COST_KEYS) {
    if (key in out) (out as CostFields)[key] = null;
  }
  return out;
}

/** The add-on as this viewer may see it: as it is with economics, its costs blank without. */
export function addOnFor<T extends CostFields>(row: T, economics: boolean): T {
  return economics ? row : withoutCosts(row);
}

/**
 * A catalog add-on's save from a viewer without boat:edit-rates: its cost
 * and vendor are left out, so an edit keeps the stored ones (the form sent
 * back the blanks it was shown) and a new add-on starts with none.
 */
export function catalogSaveFor<T extends { defaultCostCents?: unknown; vendor?: unknown }>(
  input: T,
  editRates: boolean
): Omit<T, "defaultCostCents" | "vendor"> & Partial<Pick<T, "defaultCostCents" | "vendor">> {
  if (editRates) return input;
  const { defaultCostCents: _cost, vendor: _vendor, ...rest } = input;
  return rest;
}

/**
 * A boat's offered add-ons as a viewer without boat:edit-rates saves them:
 * each one's cost left out, so one already offered keeps its own cost and a
 * new one takes the catalog's (boatService.updateBoat).
 */
export function offeredSaveFor<T extends { costCents?: unknown }>(
  assignments: readonly T[],
  editRates: boolean
): (Omit<T, "costCents"> & Partial<Pick<T, "costCents">>)[] {
  if (editRates) return [...assignments];
  return assignments.map(({ costCents: _cost, ...rest }) => rest);
}
