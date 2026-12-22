import type { addOns, addOnCategoryEnum } from "@/database/schema";

export type AddOnCategory = (typeof addOnCategoryEnum.enumValues)[number];
export type AddOn = typeof addOns.$inferSelect;

/** Catalog row as shown in the admin list. */
export interface AddOnListItem {
  id: string;
  name: string;
  description: string | null;
  category: AddOnCategory;
  defaultPriceCents: number | null;
  /** What it usually costs KOS, in cents; copied onto the trip line (blank without trip:view-economics). */
  defaultCostCents: number | null;
  /** Who KOS buys it from (blank without trip:view-economics). */
  vendor: string | null;
  isActive: boolean;
  sortOrder: number;
  imageUrl: string | null;
}

/**
 * A boat's offered add-on, joined with its catalog entry. Used by the per-boat
 * editor and the customer checkout. `priceCents` is the effective price
 * (per-boat override ?? catalog default ?? 0); `isComplimentary` wins over price.
 */
export interface ResolvedBoatAddOn {
  /** boat_add_on row id */
  id: string;
  /** catalog add_on id */
  addOnId: string;
  name: string;
  description: string | null;
  category: AddOnCategory;
  /** per-boat override; null = inherit catalog default */
  overridePriceCents: number | null;
  /** catalog suggested price */
  defaultPriceCents: number | null;
  /** effective charge per unit (0 when complimentary) */
  priceCents: number;
  /** per-boat cost to KOS; null = inherit the catalog's default cost */
  overrideCostCents: number | null;
  /** catalog default cost to KOS */
  defaultCostCents: number | null;
  /** effective cost to KOS per unit (per-boat ?? catalog), staff only */
  costCents: number | null;
  /** who KOS buys it from (catalog), staff only */
  vendor: string | null;
  isComplimentary: boolean;
  isActive: boolean;
  sortOrder: number;
  imageUrl: string | null;
}

export interface PaginatedAddOnsResponse {
  /** Their costs and vendors are blank for a viewer without trip:view-economics. */
  addOns: AddOnListItem[];
  totalCount: number;
  page: number;
  limit: number;
  totalPages: number;
  /** The viewer may change costs and vendors (boat:edit-rates, seeing them: EDIT_MARGIN). */
  canEditCosts: boolean;
  /** The viewer may change guest prices (boat:edit-rates: EDIT_RATES). */
  canEditPrices: boolean;
  /** The viewer may delete an add-on (boat:delete, as a boat: admins and super admins). */
  canDelete: boolean;
}
