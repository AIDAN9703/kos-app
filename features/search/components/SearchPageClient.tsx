"use client";

import SearchFilterBar from "./SearchFilterBar";
import SearchResults from "./SearchResults";
import SearchMap from "./map/SearchMap";
import { useBoatPages } from "@/features/search/hooks/useBoatPages";
import { SearchURLProvider, useSearchURL } from "@/features/search/hooks/useSearchURL";
import type { CategoryOption } from "@/features/search/lib/categories";
import type { Place } from "@/features/search/lib/places";
import type { SearchResults as SearchData } from "@/shared/lib/types/types";
import { cn } from "@/shared/lib/utils/general-utils";

interface SearchPageClientProps {
  /** The first boats the search finds; the rest load as the guest scrolls (useBoatPages). */
  data: SearchData;
  /** The area being searched, when there is one. */
  boundingBox?: { ne: { lat: number; lng: number }; sw: { lat: number; lng: number } };
  categories: CategoryOption[];
  /** The region searched (`?region=`), by name. */
  region: string | null;
  /** Places to offer when nothing was found. */
  places: Place[];
}

/** The search page under its filter bar: the boats, and beside them the map when it's on. */
export default function SearchPageClient(props: SearchPageClientProps) {
  return (
    <SearchURLProvider>
      <SearchLayout {...props} />
    </SearchURLProvider>
  );
}

function SearchLayout({ data, boundingBox, categories, region, places }: SearchPageClientProps) {
  const { searchParams, updateSearchParams } = useSearchURL();
  const showMap = searchParams.get("map") === "1";
  const found = useBoatPages(data);

  return (
    // --filters-h is the filter bar's height: the map pins itself right under it.
    <div className="min-h-screen bg-white [--filters-h:3.5rem]">
      <SearchFilterBar
        categories={categories}
        region={region}
        showMap={showMap}
        onMapToggle={(on) => updateSearchParams({ map: on ? "1" : null })}
      />

      <div className="md:flex">
        {/* On a phone the map takes the list's place; from md up they sit side by side. */}
        <div
          className={cn("min-w-0 flex-1", showMap && "hidden md:block md:max-w-[52%] lg:max-w-1/2")}
        >
          <div className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8">
            <SearchResults
              boats={found.boats}
              totalCount={found.totalCount}
              hasMore={found.hasMore}
              loadingMore={found.loadingMore}
              failed={found.failed}
              onLoadMore={found.loadMore}
              showMap={showMap}
              region={region}
              places={places}
            />
          </div>
        </div>

        {showMap ? (
          <div className="md:w-[48%] lg:w-1/2">
            <div className="h-[calc(100dvh-11rem)] md:sticky md:top-[calc(var(--header-h)+var(--filters-h))] md:h-[calc(100dvh-var(--header-h)-var(--filters-h))]">
              <SearchMap locations={found.locations} search={found.key} boundingBox={boundingBox} />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
