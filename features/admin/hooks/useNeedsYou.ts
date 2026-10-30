import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { NeedsYouVM } from "@/features/reports/today.types";
import type { StaffPortal } from "@/features/trips/staff-portal";
import { dashboardApi } from "../dashboard.api";

/**
 * Today and the admin's bell share this cache: one list, read once. The
 * broker portal's bell has its own (an admin there sees a broker's list).
 */
export const NEEDS_YOU_KEY = ["admin", "needs-you"] as const;

function needsYouKey(portal: StaffPortal) {
  return portal === "broker" ? (["broker", "needs-you"] as const) : NEEDS_YOU_KEY;
}

/**
 * Needs you, for Today's block and the bell. Refreshed every few minutes and
 * whenever the bell opens (the caller refetches). Today passes the page's own
 * read: it fills the cache, and a newer one (the page refreshed after an
 * action) replaces an older cache, so the bell follows. The broker portal's
 * bell passes portal "broker" (no Today there, so never an initial read).
 */
export function useNeedsYou(initial?: NeedsYouVM, portal: StaffPortal = "admin") {
  const client = useQueryClient();
  const key = needsYouKey(portal);
  const query = useQuery({
    queryKey: key,
    queryFn: () => dashboardApi.getNeedsYou(portal),
    initialData: initial,
    initialDataUpdatedAt: initial?.generatedAt.getTime(),
    staleTime: 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
  });

  useEffect(() => {
    if (!initial) return;
    const at = initial.generatedAt.getTime();
    const cached = client.getQueryState(key);
    if (!cached || cached.dataUpdatedAt < at) {
      client.setQueryData(key, initial, { updatedAt: at });
    }
  }, [client, initial, key]);

  return query;
}

/** After an action: read Needs you again, for the page and the bell. */
export function useRefreshNeedsYou(): () => void {
  const client = useQueryClient();
  return () => void client.invalidateQueries({ queryKey: NEEDS_YOU_KEY });
}
