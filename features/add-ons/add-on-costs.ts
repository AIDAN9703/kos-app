/**
 * What an add-on costs KOS and who KOS buys it from are KOS's economics
 * (staff roles spec, money behind money permissions 4 and 10): a viewer
 * without trip:view-economics gets them blank, from every door and server
 * action that returns an add-on, and a viewer without boat:edit-rates can't
 * change them. Its guest price is the rate card, as a boat's rates and
 * cleaning fee are (BUSINESS-RULES 13.7): everyone who sees the boat sees
 * it, and only boat:edit-rates changes it (the catalog's price, a boat's own
 * price, "Included at no charge"), so a role that can't discount can't lower
 * the floor it quotes from. Pure: the add-on and boat doors share it.
 */

/** What the viewer may change of an add-on's money: its guest price, and its cost and vendor. */
export interface AddOnMoneyEdits {
  /** boat:edit-rates (EDIT_RATES). */
  prices: boolean;
  /** boat:edit-rates, seeing them too (EDIT_MARGIN). */
  costs: boolean;
}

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

type CatalogMoney = "defaultPriceCents" | "defaultCostCents" | "vendor";

/**
 * A catalog add-on's save as this viewer may make it: without `costs` its
 * cost and vendor are left out, and without `prices` its guest price, so an
 * edit keeps the stored ones (the form sent back what it was shown, or the
 * blanks) and a new add-on starts with none (an admin prices it).
 */
export function catalogSaveFor<
  T extends { defaultPriceCents?: unknown; defaultCostCents?: unknown; vendor?: unknown },
>(input: T, may: AddOnMoneyEdits): Omit<T, CatalogMoney> & Partial<Pick<T, CatalogMoney>> {
  const { defaultPriceCents, defaultCostCents, vendor, ...rest } = input;
  return {
    ...rest,
    ...(may.prices && "defaultPriceCents" in input ? { defaultPriceCents } : {}),
    ...(may.costs && "defaultCostCents" in input ? { defaultCostCents } : {}),
    ...(may.costs && "vendor" in input ? { vendor } : {}),
  } as Omit<T, CatalogMoney> & Partial<Pick<T, CatalogMoney>>;
}

type OfferedMoney = "priceCents" | "isComplimentary" | "costCents";

/**
 * A boat's offered add-ons as this viewer may save them: without `costs`
 * each one's cost is left out, and without `prices` its own guest price and
 * "Included at no charge", so one already offered keeps what it has and a
 * new one takes the catalog's price and cost, charged (boatService.updateBoat).
 */
export function offeredSaveFor<
  T extends { priceCents?: unknown; isComplimentary?: unknown; costCents?: unknown },
>(
  assignments: readonly T[],
  may: AddOnMoneyEdits
): (Omit<T, OfferedMoney> & Partial<Pick<T, OfferedMoney>>)[] {
  return assignments.map((a) => {
    const { priceCents, isComplimentary, costCents, ...rest } = a;
    return {
      ...rest,
      ...(may.prices && "priceCents" in a ? { priceCents } : {}),
      ...(may.prices && "isComplimentary" in a ? { isComplimentary } : {}),
      ...(may.costs && "costCents" in a ? { costCents } : {}),
    } as Omit<T, OfferedMoney> & Partial<Pick<T, OfferedMoney>>;
  });
}
