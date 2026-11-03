import { NextRequest, NextResponse } from "next/server";
import { listLiveBoats } from "@/features/search/search.data";
import { apiErrorWithFields } from "@/shared/lib/utils/api-helpers";

/**
 * GET /api/v1/boats?region=miami&guests=8&page=1&pageSize=20
 * Live boats for the KOS Yachts app (docs/MOBILE.md), featured first, with
 * the regions its filter offers. Public and read-only: only what the boat
 * pages show. A bad filter is a 400 that names the field.
 */
export async function GET(request: NextRequest) {
  try {
    return NextResponse.json(await listLiveBoats(Object.fromEntries(request.nextUrl.searchParams)));
  } catch (error) {
    return apiErrorWithFields(error, "Couldn't load the boats.");
  }
}
