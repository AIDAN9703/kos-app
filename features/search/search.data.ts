import "server-only";

import { cache } from "react";

import { db } from "@/database/client";
import type { ApiBoatList } from "@/features/boats/boat-api.types";
import { liveBoatsQuerySchema } from "@/features/boats/boat-api.validation";
import { boatService, fromPriceSql } from "@/features/boats/boat.service";
import { apiRegions, regionNames, toApiBoatList } from "@/features/boats/domain/boat-api";
import { CATEGORY_LABELS, type CategoryOption } from "@/features/search/lib/categories";
import { SearchQueryBuilder } from "@/features/search/services/query-builder";
import { listRegions } from "@/features/settings/queries/regions.reads";
import { InvalidFields, parseOrThrow } from "@/shared/lib/errors";
import type { SearchParamsType, SearchResults } from "@/shared/lib/types/types";

/**
 * Search data layer: public boat search. Only active boats, as listing cards
 * and map pins; never a full boat row. Prices are the all-in "from" price
 * (rule 4.1): the cheapest rate, the cleaning fee and the service fee.
 */

export const searchBoats = cache(
  async ({
    searchParams,
    limit = 12,
    page = 1,
  }: {
    searchParams: SearchParamsType;
    limit?: number;
    page?: number;
  }): Promise<SearchResults> => {
    // Filters and sorting use the all-in "from" price guests see (rule 4.1).
    const query = SearchQueryBuilder.forSearch(searchParams, {
      fromPrice: fromPriceSql(await boatService.serviceFeeBps()),
    });
    const { cards, totalCount } = await boatService.searchActiveCards({
      where: query.buildConditions(),
      orderBy: query.getOrderBy(),
      limit,
      offset: (page - 1) * limit,
    });
    return {
      boats: cards,
      totalCount,
      totalPages: Math.ceil(totalCount / limit),
      locations: await boatService.getMapPins(cards),
    };
  }
);

/**
 * One page of live boats for the app (GET /api/v1/boats, docs/MOBILE.md): the
 * search page's query and cards, filtered by region and party size, featured
 * boats first. Public. Also returns the regions the app's filter offers, and
 * takes only those: any other is refused, with the ones there are.
 */
export async function listLiveBoats(raw: unknown): Promise<ApiBoatList> {
  const input = parseOrThrow(liveBoatsQuerySchema, raw);
  const [regions, serviceFeeBps] = await Promise.all([
    listRegions(db),
    boatService.serviceFeeBps(),
  ]);
  const offered = apiRegions(regions);
  if (input.region && !offered.some((r) => r.id === input.region)) {
    const message = `Pick a region: ${offered.map((r) => r.id).join(", ")}.`;
    throw new InvalidFields({ region: [message] });
  }
  const query = SearchQueryBuilder.forSearch(
    { region: input.region, passengers: input.guests?.toString() },
    { fromPrice: fromPriceSql(serviceFeeBps) }
  );
  const { cards, totalCount } = await boatService.searchActiveCards({
    where: query.buildConditions(),
    orderBy: query.getOrderBy(),
    limit: input.pageSize,
    offset: (input.page - 1) * input.pageSize,
  });
  return toApiBoatList({
    cards,
    total: totalCount,
    page: input.page,
    pageSize: input.pageSize,
    regions: offered,
    names: regionNames(regions),
  });
}

/** The boat types that have live boats, most boats first, for the search filters. */
export async function getSearchCategories(): Promise<CategoryOption[]> {
  const counts = await boatService.getActiveCategoryCounts();
  return counts.map((c) => ({ ...c, label: CATEGORY_LABELS[c.category] }));
}
