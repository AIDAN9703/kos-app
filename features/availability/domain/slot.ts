import { formatInTimeZone } from "date-fns-tz";
import { addDays, atLocalMinutes, localDate, minutesAfterLocalMidnight, type LocalDate } from "@/shared/domain/local-time";

/**
 * A slot is what Find a free boat and the composer ask about: a local date,
 * a start on the boat's wall clock, a length and a group (PORTALS 9.4, 9.5).
 * The same slot means each boat's own clock, so "10 AM" is 10 AM in Miami and
 * 10 AM in Chicago. Pure: the calendar, the composer and the reads share it.
 */

/** Whole hours (under a day), or one day: a DAY rate's length, the same clock time tomorrow. */
export type SlotLength = number | "day";

/** The length chips, in order (PORTALS 9.4: 2, 3, 4, 6, 8 hours, Day). */
export const SLOT_LENGTHS: readonly SlotLength[] = [2, 3, 4, 6, 8, "day"];

/** A new slot starts at 10:00 AM, for four hours, as a new trip does. */
export const DEFAULT_START_MINUTE = 10 * 60;
export const DEFAULT_SLOT_LENGTH: SlotLength = 4;

/** Starts are offered every half hour from 6:00 AM to 10:00 PM. */
export const START_STEP_MINUTES = 30;
export const FIRST_START_MINUTE = 6 * 60;
export const LAST_START_MINUTE = 22 * 60;

const HOUR_MS = 3_600_000;

/** The start times a picker offers, as minutes after local midnight. */
export function startChoices(): number[] {
  const out: number[] = [];
  for (let m = FIRST_START_MINUTE; m <= LAST_START_MINUTE; m += START_STEP_MINUTES) out.push(m);
  return out;
}

/** "4" or "day" in a URL → the length; anything else (or out of range) → null. */
export function parseSlotLength(raw: string | null | undefined): SlotLength | null {
  if (raw === "day") return "day";
  if (!raw || !/^\d{1,2}$/.test(raw)) return null;
  const hours = Number(raw);
  return hours >= 1 && hours <= 23 ? hours : null;
}

/** The length as a URL value: "4" or "day". */
export function formatSlotLength(length: SlotLength): string {
  return length === "day" ? "day" : String(length);
}

/** "4h" (short, the calendar bar) or "4 hours" (long, the composer); "Day" either way. */
export function slotLengthLabel(length: SlotLength, style: "short" | "long"): string {
  if (length === "day") return "Day";
  if (style === "short") return `${length}h`;
  return `${length} hour${length === 1 ? "" : "s"}`;
}

/** "09:30" or "9:30" → 570; anything that isn't a time on the half hour's grid of a day → null. */
export function parseStartMinute(raw: string | null | undefined): number | null {
  const m = raw ? /^(\d{1,2}):(\d{2})$/.exec(raw) : null;
  if (!m) return null;
  const minute = Number(m[1]) * 60 + Number(m[2]);
  return Number(m[2]) < 60 && minute >= 0 && minute < 1440 ? minute : null;
}

/** 570 → "09:30", the URL form. */
export function formatStartMinute(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

/** 570 → "9:30 AM", 600 → "10:00 AM", 720 → "12:00 PM". */
export function clockLabel(minute: number): string {
  const h = Math.floor(minute / 60) % 24;
  const m = minute % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** 600 → "10 AM", 870 → "2:30 PM": the short form for sentences ("at 10 AM"). */
export function shortClockLabel(minute: number): string {
  return clockLabel(minute).replace(":00", "");
}

/**
 * The slot's clock range in a few words: "2–6 PM", "10 AM–2 PM"; a Day is
 * just its start, "2 PM".
 */
export function slotRangeLabel(startMinute: number, length: SlotLength): string {
  const start = shortClockLabel(startMinute);
  if (length === "day") return start;
  const end = shortClockLabel((startMinute + length * 60) % 1440);
  const [startTime, startHalf] = start.split(" ");
  const [, endHalf] = end.split(" ");
  const sameHalf = startHalf === endHalf && startMinute + length * 60 < 1440;
  return sameHalf ? `${startTime}–${end}` : `${start}–${end}`;
}

/** When the slot starts and ends on this boat's clock. */
export function slotWindow(
  date: LocalDate,
  startMinute: number,
  length: SlotLength,
  timezone: string
): { startsAt: Date; endsAt: Date } {
  const startsAt = atLocalMinutes(date, startMinute, timezone);
  const endsAt =
    length === "day"
      ? atLocalMinutes(addDays(date, 1), startMinute, timezone)
      : new Date(startsAt.getTime() + length * HOUR_MS);
  return { startsAt, endsAt };
}

/**
 * The slot a saved or prefilled trip covers on this clock: its date, start
 * and length. A length that is no whole number of hours under a day, nor
 * exactly one day, has no slot (null): the composer falls back to the default.
 */
export function slotOf(
  startsAt: Date,
  endsAt: Date,
  timezone: string
): { date: LocalDate; startMinute: number; length: SlotLength } | null {
  const date = localDate(startsAt, timezone);
  const startMinute = minutesAfterLocalMidnight(startsAt, timezone);
  const ms = endsAt.getTime() - startsAt.getTime();
  const nextDay = atLocalMinutes(addDays(date, 1), startMinute, timezone);
  if (endsAt.getTime() === nextDay.getTime()) return { date, startMinute, length: "day" };
  if (ms <= 0 || ms % HOUR_MS !== 0 || ms / HOUR_MS > 23) return null;
  return { date, startMinute, length: ms / HOUR_MS };
}

/** "10 AM", "2:30 PM" on the boat's clock. */
export function timeLabel(at: Date, timezone: string): string {
  return formatInTimeZone(at, timezone, "h:mm a").replace(":00", "");
}

/** "10a", "2:30p": the calendar's compact clock. */
export function compactTimeLabel(at: Date, timezone: string): string {
  return formatInTimeZone(at, timezone, "h:mmaaaaa").replace(":00", "");
}

/**
 * A stretch of time in words, on the boat's clock: "9 AM–3 PM" when it starts
 * and ends on `day`, else with the weekdays ("Fri 9 AM–Sun 3 PM"). An end at
 * exactly midnight reads as that midnight, "12 AM".
 */
export function spanLabel(startsAt: Date, endsAt: Date, timezone: string, day: LocalDate): string {
  const sameDay = localDate(startsAt, timezone) === day && localDate(new Date(endsAt.getTime() - 1), timezone) === day;
  if (sameDay) return `${timeLabel(startsAt, timezone)}–${timeLabel(endsAt, timezone)}`;
  const at = (d: Date) => `${formatInTimeZone(d, timezone, "EEE")} ${timeLabel(d, timezone)}`;
  return `${at(startsAt)}–${at(endsAt)}`;
}

/** "Sat, Nov 21": a local date in words, without a zone. */
export function dateLabel(date: LocalDate): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
