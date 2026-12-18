import { NextRequest, NextResponse } from "next/server";
import { getMonthCalendar } from "@/features/availability/availability.data";
import { maintenanceResponse } from "@/shared/lib/maintenance";
import { apiErrorFrom } from "@/shared/lib/utils/api-helpers";

/**
 * GET /api/boats/[id]/calendar?month=YYYY-MM
 * The booking calendar's days, on the boat's clock, from today on:
 * "available", "partial" or "busy" (dates are "YYYY-MM-DD"). The proxy skips
 * this path, so the maintenance switch is asked here.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const down = maintenanceResponse(request);
  if (down) return down;

  try {
    const { id } = await params;
    const month = request.nextUrl.searchParams.get("month");
    const days = await getMonthCalendar(id, month);
    return NextResponse.json({ month, days });
  } catch (error) {
    return apiErrorFrom(error, "Couldn't load the calendar.");
  }
}
