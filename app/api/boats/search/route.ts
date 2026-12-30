import { NextRequest, NextResponse } from "next/server";
import { SEARCH_PAGE_SIZE } from "@/features/search/lib/paging";
import { searchBoats } from "@/features/search/search.data";
import { apiErrorFrom } from "@/shared/lib/utils/api-helpers";
import { normalizeSearchParams, parseNumberParam } from "@/shared/lib/utils/search-params-utils";

/** Far past the last lot of any search: a number above it is a mistake, not a page. */
const LAST_PAGE = 500;

/**
 * GET /api/boats/search?region=miami&passengers=8&page=2
 * The next lot of boats for the search page, which loads them as the guest
 * scrolls: the page's own filters and order (SearchQueryBuilder), one lot at
 * a time, with their map pins. Public and read-only: live boats as listing
 * cards, as the page itself shows them.
 */
export async function GET(request: NextRequest) {
  try {
    const params = normalizeSearchParams(Object.fromEntries(request.nextUrl.searchParams));
    const asked = Math.floor(parseNumberParam(params.page) ?? 1);
    const page = Math.min(Math.max(1, asked), LAST_PAGE);
    return NextResponse.json(
      await searchBoats({ searchParams: params, limit: SEARCH_PAGE_SIZE, page })
    );
  } catch (error) {
    return apiErrorFrom(error, "Couldn't load more boats.");
  }
}
