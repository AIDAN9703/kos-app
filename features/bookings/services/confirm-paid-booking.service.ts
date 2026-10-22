import "server-only";

import { eq, inArray, sql } from "drizzle-orm";

import { db, withSavepoint } from "@/database/db";
import { bookings } from "@/database/schema";
import { bookingStatusService } from "@/features/bookings/services/booking-status.service";
import { bookingEventsService } from "@/features/bookings/services/booking-events.service";
import { bookingService } from "@/features/bookings/services/booking.service";
import {
  availabilityService,
  isOverlapConstraintError,
} from "@/features/availability/services/availability.service";

export type ConfirmOutcome =
  /** PROPOSED → BOOKED. */
  | "booked"
  /** Already BOOKED or COMPLETED — nothing to do (balance payments, retries). */
  | "unchanged"
  /** Paid, but the boat's calendar is taken at that time — stays PROPOSED for an admin. */
  | "held"
  /** Cancelled (or not a proposal) — money arrived on a dead deal; never revived. */
  | "not_bookable";

/**
 * Money landed for this booking: confirm it, the one safe way. Only a
 * proposal becomes booked (through the status service, so history and the
 * timeline stay right). A cancelled or completed booking is never flipped
 * back, and a paid booking whose slot isn't free is held instead of
 * throwing, so a webhook retry can't loop forever on it. The boat's whole
 * calendar is checked first (blocks, imported calendars and turnaround,
 * which the database constraint doesn't see). Payments for the same boat take
 * turns (lockBoatsOf), and the constraint is the last guard.
 * Inside the payment's transaction the booking runs in a savepoint: a taken
 * slot undoes only the booking, never the payment.
 */
export async function confirmPaidBooking(
  bookingId: string,
  reason: string
): Promise<ConfirmOutcome> {
  const status = await bookingStatusService.getCurrentStatus(bookingId);
  if (status === "BOOKED" || status === "COMPLETED") return "unchanged";
  if (status !== "PROPOSED") return "not_bookable";

  const clash = await calendarClash(bookingId);
  if (clash) {
    return hold(
      bookingId,
      "⚠ Paid, but the date isn't free on the boat's calendar — held for manual resolution",
      clash
    );
  }

  try {
    await withSavepoint(() =>
      bookingStatusService.markBooked(bookingId, {
        reason,
        actorType: "system",
        channel: "stripe",
      })
    );
    return "booked";
  } catch (error) {
    if (!isOverlapConstraintError(error)) throw error;
    return hold(
      bookingId,
      "⚠ Paid, but the date was taken by another booking — held for manual resolution"
    );
  }
}

/**
 * Inside the payment's transaction, waits for any other payment on the same
 * boats to finish (until commit). Boats are locked in id order, so two
 * parties sharing boats can't deadlock.
 */
export async function lockBoatsOf(bookingIds: string[]): Promise<void> {
  if (bookingIds.length === 0) return;
  const rows = await db
    .selectDistinct({ boatId: bookings.boatId })
    .from(bookings)
    .where(inArray(bookings.id, bookingIds));
  const boatIds = rows.map((r) => r.boatId).filter((id): id is string => Boolean(id)).sort();
  for (const boatId of boatIds) {
    await db.execute(sql`select pg_advisory_xact_lock(hashtext(${"boat:" + boatId}))`);
  }
}

/**
 * What's in the way on the boat's calendar (the app's one availability
 * check), or null when the slot is free. The booking's own party never counts.
 */
async function calendarClash(bookingId: string): Promise<string | null> {
  const [trip] = await db
    .select({ boatId: bookings.boatId, start: bookings.startDateTime, end: bookings.endDateTime })
    .from(bookings)
    .where(eq(bookings.id, bookingId))
    .limit(1);
  if (!trip?.boatId || !trip.start || !trip.end) return null;
  const { conflicts } = await availabilityService.checkTimeSlotAvailability(
    trip.boatId,
    trip.start,
    trip.end,
    bookingId
  );
  if (conflicts.length === 0) return null;
  const party = new Set(await bookingService.getPartyIds(bookingId));
  const inTheWay = conflicts.filter((c) => !(c.type === "booking" && party.has(c.id)));
  return inTheWay.length > 0 ? inTheWay.map((c) => c.reason).join("; ") : null;
}

/** The paid booking stays a proposal, flagged on its timeline; the team alert follows. */
async function hold(bookingId: string, displayMessage: string, reason?: string): Promise<"held"> {
  await bookingEventsService.logEvent({
    bookingId,
    eventType: "booking.overlap_hold",
    actorType: "system",
    channel: "stripe",
    displayMessage,
    metadata: reason ? { reason } : null,
  });
  return "held";
}
