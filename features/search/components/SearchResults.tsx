"use client";

import { useEffect, useRef } from "react";
import { Check, ChevronDown, Loader2 } from "lucide-react";

import BoatListingCard from "@/features/boats/components/BoatListingCard";
import type { BoatCard } from "@/features/boats/boat.types";
import { useSearchURL } from "@/features/search/hooks/useSearchURL";
import { SEARCH_PAGE_SIZE } from "@/features/search/lib/paging";
import type { Place } from "@/features/search/lib/places";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { parseStringParam } from "@/shared/lib/utils/search-params-utils";
import { cn } from "@/shared/lib/utils/general-utils";
import SearchResultsFallback from "./SearchResultsFallback";

interface SearchResultsProps {
  /** The boats loaded so far (useBoatPages). */
  boats: BoatCard[];
  /** How many the search finds in all. */
  totalCount: number;
  /** There are more to load. */
  hasMore: boolean;
  loadingMore: boolean;
  /** The last lot asked for didn't arrive. */
  failed: boolean;
  onLoadMore: () => void;
  /** The map is beside the list, so the list has half the room. */
  showMap: boolean;
  /** The region searched (`?region=`), by name. */
  region: string | null;
  /** Places to offer when nothing was found. */
  places: Place[];
}

/** The orders the search offers (`?sort=`, read by the query builder). The first is the default. */
const SORT_OPTIONS = [
  { value: "featured", label: "Recommended" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
  { value: "length_asc", label: "Length: short to long" },
  { value: "length_desc", label: "Length: long to short" },
  { value: "newest", label: "Newest" },
] as const;

/** How far above the end of the list the next boats are asked for, so they're there on arrival. */
const LOAD_AHEAD = "800px";

export default function SearchResults({
  boats,
  totalCount,
  hasMore,
  loadingMore,
  failed,
  onLoadMore,
  showMap,
  region,
  places,
}: SearchResultsProps) {
  const { searchParams, isPending, updateSearchParams } = useSearchURL();

  // No place or region searched: the whole fleet, so the heading names none.
  const near = parseStringParam(searchParams.get("near"));
  const sort =
    SORT_OPTIONS.find((option) => option.value === searchParams.get("sort")) ?? SORT_OPTIONS[0];

  // The next boats load as the end of the list comes near: no page numbers.
  // After a failure the guest asks again with the button, not by scrolling.
  const end = useRef<HTMLDivElement>(null);
  const loadMore = useRef(onLoadMore);
  useEffect(() => {
    loadMore.current = onLoadMore;
  });
  useEffect(() => {
    const mark = end.current;
    if (!mark || !hasMore || failed) return;
    const watcher = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore.current();
      },
      { rootMargin: LOAD_AHEAD }
    );
    watcher.observe(mark);
    return () => watcher.disconnect();
    // Watched again after each lot: when the end is still in view, the next one follows.
  }, [hasMore, failed, boats.length]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-primary sm:text-2xl">
            {region ? `${region} boat rentals` : "Boat rentals"} &amp; charters
            {near ? ` in ${near}` : ""}
          </h1>
          {totalCount > 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">
              {totalCount} boat{totalCount === 1 ? "" : "s"}
            </p>
          ) : null}
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="chip" className="ml-auto shrink-0">
              <span className="sr-only">Sort by: </span>
              {sort.label}
              <ChevronDown className="text-muted-foreground" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={8} className="w-56 p-1.5">
            {SORT_OPTIONS.map((option) => (
              <DropdownMenuItem
                key={option.value}
                onSelect={() => updateSearchParams({ sort: option.value })}
                className={cn(
                  "cursor-pointer justify-between py-2.5",
                  option.value === sort.value && "font-semibold"
                )}
              >
                {option.label}
                {option.value === sort.value ? <Check aria-hidden /> : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {boats.length > 0 ? (
        <div
          aria-busy={isPending}
          className={cn(
            "grid gap-x-5 gap-y-8 transition-opacity duration-200",
            showMap
              ? "grid-cols-1 sm:grid-cols-2"
              : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
            // The boats on screen are about to be replaced.
            isPending && "opacity-50"
          )}
        >
          {boats.map((boat, index) => (
            <BoatListingCard key={boat.id} boat={boat} index={index} size="sm" />
          ))}
        </div>
      ) : (
        <SearchResultsFallback places={places} />
      )}

      {hasMore ? (
        <div ref={end} className="flex min-h-11 flex-col items-center justify-center gap-3 pt-4">
          {loadingMore ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Loading more boats
            </p>
          ) : (
            <>
              {failed ? (
                <p role="alert" className="text-sm text-muted-foreground">
                  We couldn&apos;t load more boats.
                </p>
              ) : null}
              {/* For a keyboard, and for when scrolling didn't do it. */}
              <Button variant="secondary" size="chip" onClick={onLoadMore}>
                {failed ? "Try again" : "Show more boats"}
              </Button>
            </>
          )}
        </div>
      ) : boats.length > SEARCH_PAGE_SIZE ? (
        // A list longer than its first lot says when it's over; a short one plainly is.
        <p className="pt-4 text-center text-sm text-muted-foreground">
          That&apos;s all {totalCount} boats.
        </p>
      ) : null}
    </div>
  );
}
