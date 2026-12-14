import { useQuery } from "@tanstack/react-query";
import type { NeedsYouVM } from "@/features/reports/needs-you.types";
import type { StaffPortal } from "@/features/trips/staff-portal";
import { needsYouApi } from "../needs-you/needs-you.api";

/**
 * Needs you, for the bell: refreshed every few minutes and whenever the bell
 * opens (the caller refetches). The broker portal's bell has its own cache
 * (an admin there sees a broker's list).
 */
export function useNeedsYou(portal: StaffPortal = "admin") {
  return useQuery<NeedsYouVM>({
    queryKey: [portal, "needs-you"],
    queryFn: () => needsYouApi.getNeedsYou(portal),
    staleTime: 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
  });
}
