import {
  createSearchParamsCache,
  parseAsBoolean,
  parseAsInteger,
  parseAsString,
} from "nuqs/server";
import { parseAsRegionId } from "@/features/settings/region-param";
import { ADMIN_LIST_DEFAULT_PAGE_SIZE } from "@/shared/admin/list-pagination";

/**
 * The Boats list's ops filters (PORTALS 9.8, wave 3): search, live or
 * hidden, region or no region (Settings > Regions links there), owner (KOS
 * fleet is an owner), and boats with no rate. `new=1` opens the New boat
 * sheet, with the owner filtered on already picked.
 * Read by the page (createSearchParamsCache) and the toolbar (useQueryStates).
 */
export const boatSearchParams = {
  search: parseAsString.withDefault(""),
  active: parseAsBoolean,
  region: parseAsRegionId,
  noRegion: parseAsBoolean,
  owner: parseAsString,
  noRate: parseAsBoolean,
  new: parseAsInteger,
  page: parseAsInteger.withDefault(1),
  limit: parseAsInteger.withDefault(ADMIN_LIST_DEFAULT_PAGE_SIZE),
};

export const boatSearchParamsCache = createSearchParamsCache(boatSearchParams);
