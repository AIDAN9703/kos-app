import { NextRequest, NextResponse } from "next/server";
import { getBusyWindows } from "@/features/availability/availability.data";
import { maintenanceResponse } from "@/shared/lib/maintenance";
import { apiErrorFrom } from "@/shared/lib/utils/api-helpers";

/**
 * GET /api/boats/[id]/availability?startDate=…&endDate=…
 * When the boat is taken in a window (two months at most): busy times only,
 * padded by the turnaround, with nothing about who or why. The booking
 * form's start times read it. The proxy skips this path, so the maintenance
 * switch is asked here.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const down = maintenanceResponse(request);
  if (down) return down;

  try {
    const { id } = await params;
    const search = request.nextUrl.searchParams;
    const windows = await getBusyWindows({
      boatId: id,
      startDate: search.get("startDate") ?? undefined,
      endDate: search.get("endDate") ?? undefined,
    });
    return NextResponse.json({
      windows: windows.map((w) => ({ startsAt: w.startsAt.toISOString(), busyUntil: w.busyUntil.toISOString() })),
    });
  } catch (error) {
    return apiErrorFrom(error, "Couldn't check availability.");
  }
}
