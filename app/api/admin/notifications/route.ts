import { getNotifications } from "@/features/reports/reports.data";
import { apiErrorFrom, apiSuccess } from "@/shared/lib/utils/api-helpers";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/notifications
 * The top bar's bell: Needs attention, counted (for whoever is signed in:
 * an admin sees everything, a broker their own and the unassigned).
 */
export async function GET() {
  try {
    return apiSuccess(await getNotifications());
  } catch (error) {
    return apiErrorFrom(error, "Failed to load notifications");
  }
}
