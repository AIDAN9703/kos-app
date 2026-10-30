import type { NextRequest } from "next/server";
import { getNeedsYou } from "@/features/reports/needs-you.data";
import { parsePortal } from "@/features/trips/staff-portal";
import { apiErrorFrom, apiSuccess } from "@/shared/lib/utils/api-helpers";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/notifications?portal=broker
 * Needs you, for the top bar's bell and Today (PORTALS 9.1): every row the
 * signed-in staff member may see. An admin sees everything; a broker only
 * the rows assigned to them. `portal=broker` (the broker portal's bell)
 * shows an admin what a broker sees; anything else is the admin portal.
 */
export async function GET(request: NextRequest) {
  try {
    return apiSuccess(await getNeedsYou(parsePortal(request.nextUrl.searchParams.get("portal"))));
  } catch (error) {
    return apiErrorFrom(error, "Failed to load Needs you");
  }
}
