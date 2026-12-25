import {
  addDays,
  atLocalMinutes,
  localDate,
  minutesAfterLocalMidnight,
  type LocalDate,
} from "@/shared/domain/local-time";
import type { BoatBookingOptions, BookableRate } from "../my-trips.types";

/**
 * The booking form's time rules, in the boat's region time zone (pure, so the
 * boat page and the booking page agree). They follow the server's
 * checkBoatWindow and the busy_time constraint, so a time offered here is one
 * the server takes: inside operating hours, past the notice period, and clear
 * of every busy window once the boat's turnaround is added to the end.
 */

const HOUR_MS = 3_600_000;

/** Start times every half hour. */
const STEP_MINUTES = 30;

/** With no operating hours, starts are offered from 6:00 AM to 8:00 PM. */
const DEFAULT_FIRST_START = 6 * 60;
const DEFAULT_LAST_START = 20 * 60;

export interface BusyWindow {
  startsAt: Date;
  busyUntil: Date;
}

/** When a trip of this length that starts then ends: hours on the clock, days on the calendar. */
export function rateEndsAt(
  startsAt: Date,
  rate: Pick<BookableRate, "hours" | "days">,
  timezone: string
): Date {
  if (rate.hours !== null) return new Date(startsAt.getTime() + rate.hours * HOUR_MS);
  const days = rate.days ?? 1;
  return atLocalMinutes(
    addDays(localDate(startsAt, timezone), days),
    minutesAfterLocalMidnight(startsAt, timezone),
    timezone
  );
}

/**
 * Whether the trip is at least this many hours long. Hours are real hours, but every 24 of them
 * also count as a day on the boat's calendar: 10 AM to 10 AM is a day, though it's only 23 hours
 * on the night the clocks go forward.
 */
export function lastsHours(startsAt: Date, endsAt: Date, hours: number, timezone: string): boolean {
  if (endsAt.getTime() - startsAt.getTime() >= hours * HOUR_MS) return true;
  const days = Math.floor(hours / 24);
  if (days === 0) return false;
  const byCalendar = rateEndsAt(startsAt, { hours: null, days }, timezone);
  return endsAt.getTime() >= byCalendar.getTime() + (hours - days * 24) * HOUR_MS;
}

/** The trip's end on the boat's clock, with midnight after the start day counted as 1440. */
function endMinute(
  startsAt: Date,
  endsAt: Date,
  timezone: string
): { minute: number; sameDay: boolean } {
  const startDay = localDate(startsAt, timezone);
  let day = localDate(endsAt, timezone);
  let minute = minutesAfterLocalMidnight(endsAt, timezone);
  if (minute === 0 && day > startDay) {
    minute = 1440;
    day = addDays(day, -1);
  }
  return { minute, sameDay: day === startDay };
}

/** The boat's rules for this start and length, as checkBoatWindow reads them (guest mode). */
export function fitsBoatRules(
  options: Pick<
    BoatBookingOptions,
    "timezone" | "operatingStartMinute" | "operatingEndMinute" | "advanceNoticeHours"
  >,
  startsAt: Date,
  endsAt: Date,
  now: Date
): boolean {
  if (startsAt.getTime() < now.getTime()) return false;
  if (
    options.advanceNoticeHours !== null &&
    startsAt.getTime() - now.getTime() < options.advanceNoticeHours * HOUR_MS
  ) {
    return false;
  }
  const open = options.operatingStartMinute;
  const close = options.operatingEndMinute;
  if (open === null || close === null) return true;
  const startMinute = minutesAfterLocalMidnight(startsAt, options.timezone);
  const end = endMinute(startsAt, endsAt, options.timezone);
  const underADay = !lastsHours(startsAt, endsAt, 24, options.timezone);
  if (underADay && !end.sameDay) return open === 0 && close === 1440;
  return startMinute >= open && startMinute < close && end.minute > open && end.minute <= close;
}

/** The trip, with the boat's turnaround after it, overlaps a busy window. */
export function clashes(
  startsAt: Date,
  endsAt: Date,
  turnaroundMinutes: number,
  windows: readonly BusyWindow[]
): boolean {
  const busyUntil = endsAt.getTime() + turnaroundMinutes * 60_000;
  return windows.some(
    (w) => startsAt.getTime() < w.busyUntil.getTime() && busyUntil > w.startsAt.getTime()
  );
}

/** The start times a guest can book on this date for this length, on the boat's clock. */
export function startTimesFor(
  date: LocalDate,
  options: BoatBookingOptions,
  rate: BookableRate,
  windows: readonly BusyWindow[],
  now: Date
): { minute: number; startsAt: Date; endsAt: Date }[] {
  const first = options.operatingStartMinute ?? DEFAULT_FIRST_START;
  const last =
    options.operatingEndMinute !== null
      ? options.operatingEndMinute - STEP_MINUTES
      : DEFAULT_LAST_START;
  const out: { minute: number; startsAt: Date; endsAt: Date }[] = [];
  for (let minute = first; minute <= last; minute += STEP_MINUTES) {
    const startsAt = atLocalMinutes(date, minute, options.timezone);
    const endsAt = rateEndsAt(startsAt, rate, options.timezone);
    if (!fitsBoatRules(options, startsAt, endsAt, now)) continue;
    if (clashes(startsAt, endsAt, options.turnaroundMinutes, windows)) continue;
    out.push({ minute, startsAt, endsAt });
  }
  return out;
}

/** The busy windows /api/boats/[id]/availability answers with ({ windows: [{ startsAt, busyUntil }] }). */
export function parseBusyWindows(json: unknown): BusyWindow[] {
  const rows = (json as { windows?: unknown } | null)?.windows;
  if (!Array.isArray(rows)) return [];
  const out: BusyWindow[] = [];
  for (const row of rows) {
    const { startsAt, busyUntil } = (row ?? {}) as Record<string, unknown>;
    const start = new Date(String(startsAt ?? ""));
    const end = new Date(String(busyUntil ?? ""));
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
      out.push({ startsAt: start, busyUntil: end });
    }
  }
  return out;
}

/**
 * The day statuses /api/boats/[id]/calendar answers with ({ days: [{ date,
 * status }] }), keyed "YYYY-MM-DD". Only the days that aren't free: a "busy"
 * day can't be picked, a "partial" one still has room.
 */
export function parseDayStatuses(json: unknown): Map<string, "partial" | "busy"> {
  const days = (json as { days?: unknown } | null)?.days;
  const out = new Map<string, "partial" | "busy">();
  if (!Array.isArray(days)) return out;
  for (const day of days) {
    const { date, status } = (day ?? {}) as Record<string, unknown>;
    const key = String(date ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    if (status === "busy" || status === "partial") out.set(key, status);
  }
  return out;
}

/** The booking page's address for a picked time. */
export function bookingHref(
  boatId: string,
  pick: { startsAt: Date; endsAt: Date; guests: number }
): string {
  const params = new URLSearchParams({
    start: pick.startsAt.toISOString(),
    end: pick.endsAt.toISOString(),
    guests: String(pick.guests),
  });
  return `/bookings/${boatId}/details?${params.toString()}`;
}
