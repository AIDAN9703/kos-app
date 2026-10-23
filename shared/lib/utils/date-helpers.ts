/**
 * Boat-local time. A charter runs on the boat's clock (its region's IANA time
 * zone, e.g. "America/New_York"), never the viewer's.
 */

import { fromZonedTime, formatInTimeZone } from "date-fns-tz";

/** The clock for a boat that has none yet (no region). */
const DEFAULT_TIMEZONE = "America/New_York";

/**
 * Get boat timezone or default
 */
export function getBoatTimezone(boat: { timezone?: string | null }): string {
  return boat.timezone || DEFAULT_TIMEZONE;
}

/**
 * Convert date string and time string from boat timezone to UTC ISO string
 * This is the correct way to handle date/time inputs from forms
 */
export function convertBoatDateTimeToUTC(
  dateStr: string, // YYYY-MM-DD format
  timeStr: string, // HH:mm format
  boatTimezone: string | null
): string {
  if (!dateStr) return "";

  const timezone = boatTimezone || DEFAULT_TIMEZONE;
  const time = timeStr || "00:00";
  const boatDateTimeStr = `${dateStr} ${time}:00`;
  const utcDateTime = fromZonedTime(boatDateTimeStr, timezone);

  return utcDateTime.toISOString();
}

/**
 * Format an instant in the BOAT's local time — the only correct clock for a
 * charter, since the boat leaves a physical dock. Never renders in the
 * viewer's timezone, so a customer in Chicago and the captain in Miami read
 * the same departure hour. Include "zzz" in the pattern for the zone label.
 */
export function formatBoatLocal(
  dateTime: Date | string | null | undefined,
  boatTimezone: string | null | undefined,
  pattern: string
): string {
  if (!dateTime) return "";
  const d = dateTime instanceof Date ? dateTime : new Date(dateTime);
  if (isNaN(d.getTime())) return "";
  return formatInTimeZone(d, getBoatTimezone({ timezone: boatTimezone ?? undefined }), pattern);
}
