import { NextRequest, NextResponse } from "next/server";
import { searchBroker } from "@/features/admin/admin-search.data";
import { apiErrorFrom } from "@/shared/lib/utils/api-helpers";

export const dynamic = "force-dynamic";

/**
 * GET /api/brokers/search?q=...
 * The broker portal's search bar: their own and the unassigned trips and
 * leads matching the query (PORTALS 5.1). The door checks who's asking.
 */
export async function GET(request: NextRequest) {
  try {
    return NextResponse.json({ results: await searchBroker(request.nextUrl.searchParams.get("q") ?? "") });
  } catch (error) {
    return apiErrorFrom(error, "Search failed");
  }
}
