import { createSearchParamsCache, parseAsInteger, parseAsString } from "nuqs/server";
import { ADMIN_LIST_DEFAULT_PAGE_SIZE } from "@/shared/admin/list-pagination";

/** The customers list's URL state, shared by the page and the toolbar and pagination. */
export const customerSearchParams = {
  search: parseAsString.withDefault(""),
  page: parseAsInteger.withDefault(1),
  limit: parseAsInteger.withDefault(ADMIN_LIST_DEFAULT_PAGE_SIZE),
};

export const customerSearchParamsCache = createSearchParamsCache(customerSearchParams);
