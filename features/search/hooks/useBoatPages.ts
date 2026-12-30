"use client";

import { useMemo } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";

import type { BoatCard, BoatLocation } from "@/features/boats/boat.types";
import { useSearchURL } from "@/features/search/hooks/useSearchURL";
import { searchKey } from "@/features/search/lib/paging";
import type { SearchResults } from "@/shared/lib/types/types";

/** Each boat once, in the order found: a boat listed while the guest scrolls could land on two lots. */
function once<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(item.id) && seen.add(item.id));
}

/**
 * The boats loaded so far for the search in the URL. The first lot comes with
 * the page (from the server); each next one is fetched when asked for
 * (GET /api/boats/search) and added under it. The lots are kept by the
 * search's key, so coming back from a boat's page finds the list as long as
 * it was left, and a change of filters starts a new one.
 */
export function useBoatPages(first: SearchResults) {
  const { searchParams } = useSearchURL();
  const key = searchKey(searchParams);

  const query = useInfiniteQuery({
    queryKey: ["boat-search", key],
    initialPageParam: 1,
    initialData: { pages: [first], pageParams: [1] },
    queryFn: async ({ pageParam }): Promise<SearchResults> => {
      const params = new URLSearchParams(key);
      params.set("page", String(pageParam));
      const res = await fetch(`/api/boats/search?${params.toString()}`);
      if (!res.ok) throw new Error("search fetch failed");
      return res.json();
    },
    getNextPageParam: (last, pages) =>
      pages.length < last.totalPages ? pages.length + 1 : undefined,
    // A failed lot offers "Try again": it isn't asked for over and over behind the guest's back.
    retry: false,
  });

  const pages = query.data.pages;
  const boats = useMemo<BoatCard[]>(() => once(pages.flatMap((page) => page.boats)), [pages]);
  const locations = useMemo<BoatLocation[]>(
    () => once(pages.flatMap((page) => page.locations)),
    [pages]
  );

  return {
    key,
    boats,
    locations,
    /** How many boats the search finds in all, as the newest lot counted them. */
    totalCount: pages[pages.length - 1].totalCount,
    hasMore: query.hasNextPage,
    loadingMore: query.isFetchingNextPage,
    /** The last lot asked for didn't arrive. */
    failed: query.isFetchNextPageError,
    loadMore: () => {
      if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
    },
  };
}
