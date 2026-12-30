"use client";

import { createContext, use, useCallback, useMemo, useTransition, type ReactNode } from "react";
import {
  usePathname,
  useRouter,
  useSearchParams,
  type ReadonlyURLSearchParams,
} from "next/navigation";

type ParamValue = string | number | boolean | null | undefined;

interface SearchURL {
  searchParams: ReadonlyURLSearchParams;
  /** A change to the URL is on its way: the results are about to be replaced. */
  isPending: boolean;
  /** Sets these params (null or undefined removes one) and loads the results for them. */
  updateSearchParams: (params: Record<string, ParamValue>) => void;
  /** Drops every filter. */
  clearSearchParams: () => void;
}

const SearchURLContext = createContext<SearchURL | null>(null);

/**
 * The search page's filters live in the URL, and every control on the page
 * (filters, chips, sort, the map) changes them through this one
 * provider. One transition for all of them, so the results dim the same way
 * whichever control was used.
 */
export function SearchURLProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const updateSearchParams = useCallback(
    (params: Record<string, ParamValue>) => {
      const next = new URLSearchParams(searchParams.toString());
      // An old link's page number: the list loads as it's scrolled now, from the top.
      next.delete("page");
      for (const [key, value] of Object.entries(params)) {
        if (value === null || value === undefined) next.delete(key);
        else next.set(key, String(value));
      }
      const query = next.toString();
      startTransition(() => router.push(query ? `${pathname}?${query}` : pathname));
    },
    [router, pathname, searchParams]
  );

  const clearSearchParams = useCallback(() => {
    startTransition(() => router.push(pathname));
  }, [router, pathname]);

  const value = useMemo(
    () => ({ searchParams, isPending, updateSearchParams, clearSearchParams }),
    [searchParams, isPending, updateSearchParams, clearSearchParams]
  );
  return <SearchURLContext value={value}>{children}</SearchURLContext>;
}

export function useSearchURL(): SearchURL {
  const value = use(SearchURLContext);
  if (!value) throw new Error("useSearchURL needs a SearchURLProvider above it.");
  return value;
}
