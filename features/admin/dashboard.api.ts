/**
 * Dashboard API client: Needs you for the top bar's bell (and Today's block,
 * which shares the cache), via an API route (react-query). superjson keeps
 * the rows' dates as Dates.
 */

import superjson from "superjson";
import type { NeedsYouVM } from "@/features/reports/today.types";
import type { StaffPortal } from "@/features/trips/staff-portal";
import type { ApiResponse } from "@/shared/lib/types/api.types";

export const dashboardApi = {
  /** Calls: GET /api/admin/notifications (?portal=broker in the broker portal) */
  async getNeedsYou(portal: StaffPortal = "admin"): Promise<NeedsYouVM> {
    const response = await fetch(
      portal === "broker" ? "/api/admin/notifications?portal=broker" : "/api/admin/notifications"
    );
    if (!response.ok) throw new Error(`Failed to fetch Needs you: ${response.statusText}`);
    const parsed = superjson.deserialize<ApiResponse<NeedsYouVM>>(await response.json());
    if (!parsed.success || parsed.data === undefined)
      throw new Error(parsed.error || "Failed to fetch Needs you");
    return parsed.data;
  },
};
