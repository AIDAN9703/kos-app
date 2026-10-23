import { NextRequest, NextResponse } from "next/server";
import { getStaffCalendar } from "@/features/trips/calendar.data";
import { clashingItemIds } from "@/features/trips/components/calendar/calendar-model";
import { BUSY_KIND_LABELS, STAGE_LABELS } from "@/features/trips/trip-presentation";
import { apiErrorFrom } from "@/shared/lib/utils/api-helpers";

/**
 * GET /api/admin/calendar-events?start=…&end=…&boatId=…
 * FullCalendar's event feed for an admin boat calendar: the boat's trips
 * (completed ones too), holds, blocks and imported events, from the admin
 * calendar door. `extendedProps.type` is "booking" for a trip or hold (with
 * `tripId`; `bookingId` carries the same id for the old dialog), "block",
 * or "external" for an imported event (`clash` when it overlaps a trip).
 * Clashes follow the desk grid's rule (clashingItemIds): a trip's time with
 * its turnaround, and never a completed trip.
 */

const COLORS = {
  booked: "#d4a24c",
  completed: "#64748b",
  hold: "#3b82f6",
  block: "#475569",
  external: "#6b7280",
  clash: "#ef4444",
};

export async function GET(request: NextRequest) {
  try {
    const search = request.nextUrl.searchParams;
    const boatId = search.get("boatId");
    const calendar = await getStaffCalendar({
      from: search.get("start"),
      to: search.get("end"),
      boatId: boatId || undefined,
    });
    const holdUntil = new Map(
      calendar.busy.filter((b) => b.tripBoatId).map((b) => [b.tripBoatId as string, b.expiresAt])
    );
    const clashing = clashingItemIds(calendar);

    return NextResponse.json(
      calendar.trips.map((item) => {
        const clash = clashing.has(item.id);
        const base = {
          id: `${item.kind.toLowerCase()}-${item.id}`,
          title: item.kind === "TRIP" || item.kind === "HOLD" ? `${item.label} (${item.boatName})` : item.label,
          start: item.startsAt.toISOString(),
          end: item.endsAt.toISOString(),
          textColor: "#ffffff",
        };
        if (item.kind === "TRIP" || item.kind === "HOLD") {
          const color =
            item.kind === "HOLD"
              ? COLORS.hold
              : item.stage === "COMPLETED"
                ? COLORS.completed
                : clash
                  ? COLORS.clash
                  : COLORS.booked;
          return {
            ...base,
            backgroundColor: color,
            borderColor: clash ? COLORS.clash : color,
            extendedProps: {
              type: "booking",
              kind: item.kind,
              tripId: item.tripId,
              bookingId: item.tripId,
              tripRef: item.tripRef,
              boatId: item.boatId,
              boatName: item.boatName,
              customerName: item.label,
              stage: item.stage,
              bookingStatus: item.stage
                ? STAGE_LABELS[item.stage]
                : item.busyKind
                  ? BUSY_KIND_LABELS[item.busyKind]
                  : "Hold",
              holdExpiresAt: holdUntil.get(item.id)?.toISOString() ?? null,
              clash,
            },
          };
        }
        if (item.kind === "BLOCK") {
          return {
            ...base,
            backgroundColor: COLORS.block,
            borderColor: COLORS.block,
            extendedProps: { type: "block", blockId: item.id, boatId: item.boatId, busyKind: item.busyKind },
          };
        }
        return {
          ...base,
          backgroundColor: clash ? COLORS.clash : COLORS.external,
          borderColor: clash ? COLORS.clash : COLORS.external,
          extendedProps: { type: "external", boatId: item.boatId, clash },
        };
      })
    );
  } catch (error) {
    return apiErrorFrom(error, "Failed to fetch calendar events");
  }
}
