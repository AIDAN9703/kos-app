import {
  addDays,
  atLocalMinutes,
  localDate,
  minutesAfterLocalMidnight,
  type LocalDate,
} from "@/shared/domain/local-time";
import type { BoatBookingOptions, BookableRate } from "../../my-trips.types";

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
  const underADay = endsAt.getTime() - startsAt.getTime() < 24 * HOUR_MS;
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

/** "14:30" for 870 minutes after midnight. */
export function minutesToClock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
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

/**
 * Busy windows from /api/boats/[id]/availability. Read loosely: the route's
 * rows carry startTime/endTime or startsAt/busyUntil.
 */
export function parseBusyWindows(json: unknown): BusyWindow[] {
  const body = (json ?? {}) as Record<string, unknown>;
  const rows = [body.conflicts, body.windows, body.busy].find(Array.isArray) as
    | unknown[]
    | undefined;
  const out: BusyWindow[] = [];
  for (const row of rows ?? []) {
    const r = (row ?? {}) as Record<string, unknown>;
    const start = new Date(String(r.startsAt ?? r.startTime ?? ""));
    const end = new Date(String(r.busyUntil ?? r.endTime ?? r.endsAt ?? ""));
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
      out.push({ startsAt: start, busyUntil: end });
    }
  }
  return out;
}

/** Day statuses from /api/boats/[id]/calendar, keyed "YYYY-MM-DD": "busy" days can't be picked. */
export function parseDayStatuses(json: unknown): Map<string, "partial" | "busy"> {
  const body = (json ?? {}) as Record<string, unknown>;
  const days = Array.isArray(body.days) ? (body.days as unknown[]) : [];
  const out = new Map<string, "partial" | "busy">();
  for (const day of days) {
    const d = (day ?? {}) as Record<string, unknown>;
    const key = String(d.date ?? "").slice(0, 10);
    const status = String(d.status ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    if (status === "busy" || status === "booked" || status === "blocked") out.set(key, "busy");
    else if (status === "partial") out.set(key, "partial");
  }
  return out;
}

/** The booking page's address for a picked time. */
export function bookingHref(
  boatId: string,
  pick: {
    startsAt: Date;
    endsAt: Date;
    guests: number;
    addOns?: { addOnId: string; quantity: number }[];
  }
): string {
  const params = new URLSearchParams({
    start: pick.startsAt.toISOString(),
    end: pick.endsAt.toISOString(),
    guests: String(pick.guests),
  });
  if (pick.addOns && pick.addOns.length > 0) params.set("addOns", JSON.stringify(pick.addOns));
  return `/bookings/${boatId}/details?${params.toString()}`;
}
