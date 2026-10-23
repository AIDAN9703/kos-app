/**
 * The calendar feed KOS shares with other platforms and calendar apps.
 *
 * URL: /api/calendar/feed.ics?token=<signed token>
 *
 * - No session: the link is subscribed to from Google Calendar ("From URL"),
 *   Apple Calendar, Outlook or a marketplace.
 * - The token is signed (CALENDAR_FEED_SECRET) and names a boat and its
 *   feed version, so staff retire every link by making a new one.
 * - Busy times only, each "Busy", ending when the turnaround ends: no names,
 *   no notes, no links back into KOS (rule 10.5).
 * - Links from before feed versions (?scope=bookings&boatId=…&token=<hex>)
 *   keep working until the boat's link is replaced.
 */

import { NextRequest, NextResponse } from "next/server";

import { getCalendarFeed } from "@/features/availability/availability.data";
import { UserFacingError } from "@/shared/lib/errors";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  try {
    const feed = await getCalendarFeed(params.get("token") ?? "", {
      scope: params.get("scope"),
      boatId: params.get("boatId"),
      captainId: params.get("captainId"),
    });
    return new NextResponse(feed.ics, {
      status: 200,
      headers: {
        "content-type": "text/calendar; charset=utf-8",
        "cache-control": "private, max-age=300", // calendar apps poll about hourly anyway
        "content-disposition": `inline; filename="${feed.filename}"`,
      },
    });
  } catch (error) {
    if (error instanceof UserFacingError) return new NextResponse(error.message, { status: error.status });
    console.error("[calendar/feed.ics]", error);
    return new NextResponse("The calendar feed isn't available right now.", { status: 500 });
  }
}
