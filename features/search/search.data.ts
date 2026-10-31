import "server-only";

import { cache } from "react";

import { db } from "@/database/client";
import type { ApiBoatList } from "@/features/boats/boat-api.types";
import { liveBoatsQuerySchema } from "@/features/boats/boat-api.validation";
import { boatService, fromPriceSql } from "@/features/boats/boat.service";
import { apiRegions, regionNames, toApiBoatList } from "@/features/boats/domain/boat-api";
import { SearchQueryBuilder } from "@/features/search/services/query-builder";
import { listRegions } from "@/features/settings/queries/regions.reads";
import type { boats } from "@/database/schema";
import { parseOrThrow } from "@/shared/lib/errors";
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
 * boats first. Public. Also returns the regions the app's filter offers.
 */
export async function listLiveBoats(raw: unknown): Promise<ApiBoatList> {
  const input = parseOrThrow(liveBoatsQuerySchema, raw);
  const query = SearchQueryBuilder.forSearch(
    { region: input.region, passengers: input.guests?.toString() },
    { fromPrice: fromPriceSql(await boatService.serviceFeeBps()) }
  );
  const [{ cards, totalCount }, regions] = await Promise.all([
    boatService.searchActiveCards({
      where: query.buildConditions(),
      orderBy: query.getOrderBy(),
      limit: input.pageSize,
      offset: (input.page - 1) * input.pageSize,
    }),
    listRegions(db),
  ]);
  return toApiBoatList({
    cards,
    total: totalCount,
    page: input.page,
    pageSize: input.pageSize,
    regions: apiRegions(regions),
    names: regionNames(regions),
  });
}

const CATEGORY_LABELS: Record<(typeof boats.$inferSelect)["category"], string> = {
  YACHT: "Yachts",
  SAILBOAT: "Sailboats",
  PONTOON: "Pontoon Boats",
  FISHING: "Fishing Boats",
  SPEEDBOAT: "Speedboats",
  HOUSEBOAT: "Houseboats",
  JET_SKI: "Jet Skis",
  OTHER: "Other",
};

/** Categories with active boats, for the search filters. */
export async function getSearchCategories(): Promise<
  { category: string; count: number; displayName: string }[]
> {
  const counts = await boatService.getActiveCategoryCounts();
  return counts.map((c) => ({ ...c, displayName: CATEGORY_LABELS[c.category] }));
}
