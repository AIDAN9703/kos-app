import "server-only";

import { and, eq, gt, gte, inArray, lt, lte } from "drizzle-orm";

import { db } from "@/database/db";
import { bookingPricing, bookings, boatExternalCalendarEvents, boats } from "@/database/schema";

/**
 * Calendar reads: booked trips and imported busy blocks for the admin
 * calendar, and booked trips for the subscribable iCal feeds. Server-only and
 * not access-checked: availability.data.ts checks the viewer (or the feed's
 * signed token) first.
 */

/**
 * Trips shown on the calendar and in feeds: booked and sailed. Past trips move
 * to COMPLETED and must not vanish. What blocks availability is separate
 * (CALENDAR_BLOCKING_STATUSES in availability.service.ts).
 */
const CALENDAR_DISPLAY_STATUSES = ["BOOKED", "COMPLETED"] as const;

/** Booked trips and imported (iCal) blocks overlapping a window, optionally for one boat. */
export async function getCalendarEvents(start: Date, end: Date, boatId?: string) {
  // Overlap, not starts-within: a multi-day charter that began before the
  // visible window must still render inside it.
  const [booked, external] = await Promise.all([
    db
      .select({
        id: bookings.id,
        customerName: bookings.customerName,
        customerEmail: bookings.customerEmail,
        start: bookings.startDateTime,
        end: bookings.endDateTime,
        status: bookings.bookingStatus,
        boatId: bookings.boatId,
        boatName: boats.name,
        numberOfPassengers: bookings.numberOfPassengers,
        totalAmountCents: bookingPricing.totalAmountCents,
      })
      .from(bookings)
      .leftJoin(bookingPricing, eq(bookings.id, bookingPricing.bookingId))
      .leftJoin(boats, eq(bookings.boatId, boats.id))
      .where(
        and(
          lt(bookings.startDateTime, end),
          gt(bookings.endDateTime, start),
          inArray(bookings.bookingStatus, [...CALENDAR_DISPLAY_STATUSES]),
          boatId ? eq(bookings.boatId, boatId) : undefined
        )
      ),
    db
      .select({
        id: boatExternalCalendarEvents.id,
        summary: boatExternalCalendarEvents.summary,
        start: boatExternalCalendarEvents.startTime,
        end: boatExternalCalendarEvents.endTime,
        boatId: boatExternalCalendarEvents.boatId,
      })
      .from(boatExternalCalendarEvents)
      .where(
        and(
          lt(boatExternalCalendarEvents.startTime, end),
          gt(boatExternalCalendarEvents.endTime, start),
          boatId ? eq(boatExternalCalendarEvents.boatId, boatId) : undefined
        )
      ),
  ]);
  return { booked, external };
}

/** Booked trips' times for an iCal feed, by boat or captain. Busy times only (rule 10.5). */
export async function getFeedBookings(filter: {
  start: Date;
  end: Date;
  boatId?: string;
  captainId?: string;
}) {
  return db
    .select({
      id: bookings.id,
      startDateTime: bookings.startDateTime,
      endDateTime: bookings.endDateTime,
    })
    .from(bookings)
    .where(
      and(
        gte(bookings.startDateTime, filter.start),
        lte(bookings.startDateTime, filter.end),
        inArray(bookings.bookingStatus, [...CALENDAR_DISPLAY_STATUSES]),
        filter.boatId ? eq(bookings.boatId, filter.boatId) : undefined,
        filter.captainId ? eq(bookings.captainUserId, filter.captainId) : undefined
      )
    );
}
