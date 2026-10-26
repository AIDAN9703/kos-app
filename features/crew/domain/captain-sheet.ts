import type { CaptainTripSheet } from "@/features/messaging/templates/captain";
import { formatBoatWhen } from "@/features/trips/trip-presentation";
import { addDays, localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { OPEN_STAGES, type TripStage } from "@/shared/domain/values";

/**
 * The captain's notices (PORTALS 10.1 row 25): what goes on the trip sheet,
 * whether a notice is still due, and who gets a text. Pure.
 */

/** The captain on a trip boat, as the notices reach them. */
export interface CaptainContact {
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  /** user.sms_notifications: NONE turns their texts off. */
  smsNotifications: "ALL" | "IMPORTANT_ONLY" | "NONE" | null;
}

/** One trip boat and its captain, as captain-sheet.reads.ts reads them. */
export interface CaptainSheetFacts {
  tripId: string;
  tripNumber: number;
  stage: TripStage;
  timezone: string;
  occasion: string | null;
  guestNotes: string | null;
  guestName: string;
  tripBoatId: string;
  boatName: string;
  dockInfo: string | null;
  pickupLocation: string | null;
  startsAt: Date;
  endsAt: Date;
  guestCount: number;
  removedAt: Date | null;
  /** Null when the boat has no captain now. */
  captain: CaptainContact | null;
}

/** Trimmed, or null when blank. */
const text = (s: string | null) => s?.trim() || null;

/** The sheet the captain's templates render. Staff notes and money stay off it. */
export function captainSheet(f: CaptainSheetFacts & { captain: CaptainContact }): CaptainTripSheet {
  return {
    tripRef: formatTripRef(f.tripNumber),
    tripBoatId: f.tripBoatId,
    captainName: f.captain.name,
    boatName: f.boatName,
    startsAt: f.startsAt.toISOString(),
    endsAt: f.endsAt.toISOString(),
    localWhen: formatBoatWhen(f.startsAt, f.endsAt, f.timezone, { zone: true }),
    dock: text(f.dockInfo),
    pickup: text(f.pickupLocation),
    guestCount: f.guestCount,
    guestName: f.guestName,
    occasion: text(f.occasion),
    guestNotes: text(f.guestNotes),
    booked: f.stage === "RESERVED" || f.stage === "CONFIRMED",
  };
}

/**
 * The notice still applies: the trip is open, the boat is still on it, and
 * this captain is still its captain (a change since would send its own).
 */
export function noticeStillDue(
  f: CaptainSheetFacts,
  captainUserId: string
): f is CaptainSheetFacts & { captain: CaptainContact } {
  return (
    OPEN_STAGES.includes(f.stage) && f.removedAt === null && f.captain?.userId === captainUserId
  );
}

/** The boat starts on the day after today, in the trip's zone. */
export function startsTomorrow(startsAt: Date, now: Date, timezone: string): boolean {
  return localDate(startsAt, timezone) === addDays(localDate(now, timezone), 1);
}

/** The number to text, or null: none on file, or they turned texts off. */
export function captainTextTo(c: CaptainContact): string | null {
  const phone = c.phone?.trim();
  return phone && c.smsNotifications !== "NONE" ? phone : null;
}

/** captain.trip_assigned: each assignment is deliberate, so each sends (the time keeps it apart). */
export function captainAssignedKey(tripBoatId: string, captainUserId: string, at: Date): string {
  return `captain_assigned:${tripBoatId}:${captainUserId}:${at.toISOString()}`;
}
