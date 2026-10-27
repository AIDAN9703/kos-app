import {
  createSearchParamsCache,
  parseAsBoolean,
  parseAsInteger,
  parseAsString,
  parseAsStringEnum,
} from "nuqs/server";
import { ADMIN_LIST_DEFAULT_PAGE_SIZE } from "@/shared/admin/list-pagination";
import { OWNER_APPROVALS, REGION_IDS } from "@/shared/domain/values";

/**
 * The Boats list's ops filters (PORTALS 9.8, wave 3): search, live or
 * hidden, region, owner (KOS fleet is an owner), Ask or Pre-approved, and
 * boats with no rate. `new=1` opens the New boat sheet, with the owner
 * filtered on already picked.
 * Read by the page (createSearchParamsCache) and the toolbar (useQueryStates).
 */
export const boatSearchParams = {
  search: parseAsString.withDefault(""),
  active: parseAsBoolean,
  region: parseAsStringEnum([...REGION_IDS]),
  owner: parseAsString,
  approval: parseAsStringEnum([...OWNER_APPROVALS]),
  noRate: parseAsBoolean,
  new: parseAsInteger,
  page: parseAsInteger.withDefault(1),
  limit: parseAsInteger.withDefault(ADMIN_LIST_DEFAULT_PAGE_SIZE),
};

export const boatSearchParamsCache = createSearchParamsCache(boatSearchParams);
