"use client";

import { Check, ChevronDown } from "lucide-react";

import BoatListingCard from "@/features/boats/components/BoatListingCard";
import type { BoatCard } from "@/features/boats/boat.types";
import { useSearchURL } from "@/features/search/hooks/useSearchURL";
import type { Place } from "@/features/search/lib/places";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/shared/components/ui/pagination";
import { parseStringParam } from "@/shared/lib/utils/search-params-utils";
import { cn } from "@/shared/lib/utils/general-utils";
import SearchResultsFallback from "./SearchResultsFallback";

interface SearchResultsProps {
  boats: BoatCard[];
  totalCount: number;
  currentPage: number;
  totalPages: number;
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

/** The pages to link: the first, the last and the ones around this one, with "gap" where pages are skipped. */
function pageLinks(current: number, total: number): (number | "gap")[] {
  const shown = new Set([1, total, current - 1, current, current + 1]);
  const links: (number | "gap")[] = [];
  let last = 0;
  for (let page = 1; page <= total; page++) {
    if (!shown.has(page)) continue;
    if (page - last > 1) links.push("gap");
    links.push(page);
    last = page;
  }
  return links;
}

/** A plain left click, with no key held: anything else is the browser's (a new tab, a new window). */
const isPlainClick = (event: React.MouseEvent) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

export default function SearchResults({
  boats,
  totalCount,
  currentPage,
  totalPages,
  showMap,
  region,
  places,
}: SearchResultsProps) {
  const { searchParams, isPending, updateSearchParams } = useSearchURL();

  // No place or region searched: the whole fleet, so the heading names none.
  const near = parseStringParam(searchParams.get("near"));
  const sort =
    SORT_OPTIONS.find((option) => option.value === searchParams.get("sort")) ?? SORT_OPTIONS[0];

  /** A page's own address, filters and all: what its link opens in a new tab, and what a crawler follows. */
  const pageHref = (page: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", String(page));
    return `/boats/search?${params.toString()}`;
  };
  /** In this tab the page changes in place, like every other control here. */
  const goToPage = (page: number) => (event: React.MouseEvent) => {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    updateSearchParams({ page });
  };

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
              {totalPages > 1 ? ` · Page ${currentPage} of ${totalPages}` : ""}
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
                onSelect={() => updateSearchParams({ sort: option.value, page: 1 })}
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

      {totalPages > 1 ? (
        <Pagination className="pt-4">
          <PaginationContent>
            {currentPage > 1 ? (
              <PaginationItem>
                <PaginationPrevious
                  href={pageHref(currentPage - 1)}
                  onClick={goToPage(currentPage - 1)}
                />
              </PaginationItem>
            ) : null}

            {pageLinks(currentPage, totalPages).map((page, index) =>
              page === "gap" ? (
                <PaginationItem key={`gap-${index}`}>
                  <PaginationEllipsis />
                </PaginationItem>
              ) : (
                <PaginationItem key={page}>
                  <PaginationLink
                    href={pageHref(page)}
                    onClick={goToPage(page)}
                    isActive={page === currentPage}
                  >
                    {page}
                  </PaginationLink>
                </PaginationItem>
              )
            )}

            {currentPage < totalPages ? (
              <PaginationItem>
                <PaginationNext
                  href={pageHref(currentPage + 1)}
                  onClick={goToPage(currentPage + 1)}
                />
              </PaginationItem>
            ) : null}
          </PaginationContent>
        </Pagination>
      ) : null}
    </div>
  );
}
