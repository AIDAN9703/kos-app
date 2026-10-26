import { getNeedsYou } from "@/features/reports/needs-you.data";
import { apiErrorFrom, apiSuccess } from "@/shared/lib/utils/api-helpers";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/notifications
 * Needs you, for the top bar's bell and Today (PORTALS 9.1): every row the
 * signed-in staff member may see. An admin sees everything; a broker only
 * the rows assigned to them.
 */
export async function GET() {
  try {
    return apiSuccess(await getNeedsYou());
  } catch (error) {
    return apiErrorFrom(error, "Failed to load Needs you");
  }
}
