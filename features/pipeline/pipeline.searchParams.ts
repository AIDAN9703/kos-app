import {
  createSearchParamsCache,
  parseAsInteger,
  parseAsString,
  parseAsStringLiteral,
} from "nuqs/server";
import { parseAsRegionId } from "@/features/settings/region-param";
import { ADMIN_LIST_DEFAULT_PAGE_SIZE } from "@/shared/admin/list-pagination";
import { BOOKING_SOURCES } from "@/shared/domain/values";
import { LANES } from "./domain/lanes";
import { WAITING_ON } from "./domain/next-move";

/**
 * Trips' URL state (PORTALS 9.2), shared by the page (createSearchParamsCache)
 * and the toolbar and pagination (useQueryStates). The admin list and the
 * broker portal read the same parameters. No lane means Open, or every lane
 * while searching.
 */
export const pipelineSearchParams = {
  lane: parseAsStringLiteral(LANES),
  search: parseAsString.withDefault(""),
  /** Whose (admins; a broker's list is only ever their own): null = everyone. */
  scope: parseAsStringLiteral(["mine", "unassigned"] as const),
  waiting: parseAsStringLiteral(WAITING_ON),
  /** One staff member's (admins; a person page links here). */
  staff: parseAsString,
  region: parseAsRegionId,
  source: parseAsStringLiteral(BOOKING_SOURCES),
  boat: parseAsString,
  owner: parseAsString,
  time: parseAsStringLiteral(["upcoming", "past"] as const),
  page: parseAsInteger.withDefault(1),
  limit: parseAsInteger.withDefault(ADMIN_LIST_DEFAULT_PAGE_SIZE),
};

export const pipelineSearchParamsCache = createSearchParamsCache(pipelineSearchParams);
