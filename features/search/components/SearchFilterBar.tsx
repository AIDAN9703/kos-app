"use client";

import { useState } from "react";
import { List, Map, SlidersHorizontal, X } from "lucide-react";

import FilterModal from "./FilterModal";
import { useSearchURL } from "@/features/search/hooks/useSearchURL";
import {
  countActiveFilters,
  getActiveFilterTags,
  removeFilterTag,
} from "@/features/search/lib/active-filters";
import type { CategoryOption } from "@/features/search/lib/categories";
import { Button } from "@/shared/components/ui/button";

interface SearchFilterBarProps {
  categories: CategoryOption[];
  /** The region searched (`?region=`), by name. */
  region: string | null;
  showMap: boolean;
  onMapToggle: (on: boolean) => void;
}

/**
 * The bar under the site's top bar: Filters, a chip for each filter that's
 * on (tap one to drop it), and the map switch. One line, always: the chips
 * scroll sideways instead of wrapping, so the bar's height never changes
 * under the map.
 */
export default function SearchFilterBar({
  categories,
  region,
  showMap,
  onMapToggle,
}: SearchFilterBarProps) {
  const { searchParams, updateSearchParams } = useSearchURL();
  const [filtersOpen, setFiltersOpen] = useState(false);

  const filterCount = countActiveFilters(searchParams);
  const tags = getActiveFilterTags(searchParams, region);

  return (
    <>
      <div className="border-b border-gray-200 bg-white md:sticky md:top-[var(--header-h)] md:z-40">
        <div className="mx-auto flex h-[var(--filters-h)] max-w-[1600px] items-center gap-2 px-4 sm:px-6 lg:px-8">
          <Button
            variant="secondary"
            size="chip"
            onClick={() => setFiltersOpen(true)}
            className="shrink-0"
          >
            <SlidersHorizontal aria-hidden />
            Filters
            {filterCount > 0 ? (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-white">
                {filterCount}
              </span>
            ) : null}
          </Button>

          <ul className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {tags.map((tag) => (
              <li key={tag.id} className="shrink-0">
                <Button
                  variant="secondary"
                  size="chip"
                  onClick={() => updateSearchParams(removeFilterTag(searchParams, tag))}
                  aria-label={`Remove filter: ${tag.label}`}
                  className="max-w-60 font-medium"
                >
                  <span className="truncate">{tag.label}</span>
                  <X className="text-muted-foreground" aria-hidden />
                </Button>
              </li>
            ))}
          </ul>

          <Button
            variant={showMap ? "default" : "secondary"}
            size="chip"
            onClick={() => onMapToggle(!showMap)}
            aria-pressed={showMap}
            className="shrink-0"
          >
            {/* On a phone the map takes the list's place, so the button offers the list back. */}
            {showMap ? <List className="md:hidden" aria-hidden /> : null}
            <Map className={showMap ? "max-md:hidden" : undefined} aria-hidden />
            <span className="md:hidden">{showMap ? "List" : "Map"}</span>
            <span className="max-md:hidden">{showMap ? "Hide map" : "Show map"}</span>
          </Button>
        </div>
      </div>

      <FilterModal
        categories={categories}
        isOpen={filtersOpen}
        onClose={() => setFiltersOpen(false)}
      />
    </>
  );
}
