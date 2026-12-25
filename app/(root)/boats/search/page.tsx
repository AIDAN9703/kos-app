import { Suspense } from "react";
import type { Metadata } from "next";

import { MyOfferLine } from "@/features/offers/components/public/MyOfferLine";
import SearchPageClient from "@/features/search/components/SearchPageClient";
import SearchSkeleton from "@/features/search/components/SearchSkeleton";
import { getPlaces } from "@/features/search/places.data";
import { getSearchCategories, searchBoats } from "@/features/search/search.data";
import { regionNameIn } from "@/features/settings/domain/regions";
import { parseAsRegionId } from "@/features/settings/region-param";
import { getRegionChoices } from "@/features/settings/regions.data";
import {
  extractBoundingBox,
  normalizeSearchParams,
  parseNumberParam,
  parseStringParam,
} from "@/shared/lib/utils/search-params-utils";

export const metadata: Metadata = {
  title: "Search Boats",
  description: "Search for luxury yachts and boats available for charter.",
  alternates: {
    canonical: "https://www.kosyachts.com/boats/search",
  },
};

const PAGE_SIZE = 12;

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** The boat search. Every filter is in the URL, so a search can be linked, shared and gone back to. */
export default function SearchPage({ searchParams }: Props) {
  return (
    <>
      <MyOfferLine />
      <Suspense fallback={<SearchSkeleton />}>
        <Results searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/**
 * Reads the search and loads its boats. The skeleton stands in while the
 * page first loads; a later change of filters keeps the boats on screen,
 * dimmed, until the new ones arrive (SearchURLProvider's transition).
 */
async function Results({ searchParams }: Props) {
  const params = normalizeSearchParams(await searchParams);
  // A page below 1 (or not a number) is the first page.
  const page = Math.max(1, Math.floor(parseNumberParam(params.page) ?? 1));
  const regionId = parseAsRegionId.parse(parseStringParam(params.region) ?? "");
  const [data, categories, region] = await Promise.all([
    searchBoats({ searchParams: params, limit: PAGE_SIZE, page }),
    getSearchCategories(),
    regionId ? getRegionChoices().then((regions) => regionNameIn(regions, regionId)) : null,
  ]);

  return (
    <SearchPageClient
      data={data}
      currentPage={page}
      boundingBox={extractBoundingBox(params)}
      categories={categories}
      region={region}
      places={data.boats.length === 0 ? await getPlaces() : []}
    />
  );
}
