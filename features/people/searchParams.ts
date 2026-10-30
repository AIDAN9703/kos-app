import {
  createSearchParamsCache,
  parseAsBoolean,
  parseAsInteger,
  parseAsString,
  parseAsStringLiteral,
} from "nuqs/server";
import { ADMIN_LIST_DEFAULT_PAGE_SIZE } from "@/shared/admin/list-pagination";
import { PEOPLE_PILLS } from "./domain/people";

/**
 * The People list's URL state, shared by the page (createSearchParamsCache)
 * and its toolbar (useQueryStates). ?list=email shows the marketing email
 * list instead (its own state is features/marketing/searchParams.ts).
 */
export const peopleSearchParams = {
  search: parseAsString.withDefault(""),
  /** A pill; none = Everyone. */
  role: parseAsStringLiteral(PEOPLE_PILLS),
  list: parseAsStringLiteral(["email"] as const),
  emailOk: parseAsBoolean.withDefault(false),
  textsOk: parseAsBoolean.withDefault(false),
  hasLogin: parseAsBoolean.withDefault(false),
  deactivated: parseAsBoolean.withDefault(false),
  page: parseAsInteger.withDefault(1),
  limit: parseAsInteger.withDefault(ADMIN_LIST_DEFAULT_PAGE_SIZE),
  /** ?new=1 opens Add person (the toolbar's +, the top bar's + menu), or New owner on the Owners pill. */
  new: parseAsInteger,
};

export const peopleSearchParamsCache = createSearchParamsCache(peopleSearchParams);
