import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { NeedsYouVM } from "@/features/reports/today.types";
import { dashboardApi } from "../dashboard.api";

/** Today and the bell share this cache: one list, read once. */
export const NEEDS_YOU_KEY = ["admin", "needs-you"] as const;

/**
 * Needs you, for Today's block and the bell. Refreshed every few minutes and
 * whenever the bell opens (the caller refetches). Today passes the page's own
 * read: it fills the cache, and a newer one (the page refreshed after an
 * action) replaces an older cache, so the bell follows.
 */
export function useNeedsYou(initial?: NeedsYouVM) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: NEEDS_YOU_KEY,
    queryFn: dashboardApi.getNeedsYou,
    initialData: initial,
    initialDataUpdatedAt: initial?.generatedAt.getTime(),
    staleTime: 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
  });

  useEffect(() => {
    if (!initial) return;
    const at = initial.generatedAt.getTime();
    const cached = client.getQueryState(NEEDS_YOU_KEY);
    if (!cached || cached.dataUpdatedAt < at) {
      client.setQueryData(NEEDS_YOU_KEY, initial, { updatedAt: at });
    }
  }, [client, initial]);

  return query;
}

/** After an action: read Needs you again, for the page and the bell. */
export function useRefreshNeedsYou(): () => void {
  const client = useQueryClient();
  return () => void client.invalidateQueries({ queryKey: NEEDS_YOU_KEY });
}
