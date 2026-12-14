import { formatInTimeZone } from "date-fns-tz";

/**
 * Days and times as the trip and lead pages say them (UI-GUIDE): a day is
 * "Wed, Oct 28", with the year only when it isn't this year; a time is
 * "9:00 AM"; a range "9:00 AM–5:00 PM". Times read on the boat's clock (the
 * trip's zone). Pure and client-safe.
 */

/** "Wed, Oct 28", or "Wed, Oct 28, 2027" in another year, on `timeZone`'s calendar. */
export function dayWords(at: Date, timeZone: string, now: Date): string {
  const thisYear = formatInTimeZone(now, timeZone, "yyyy");
  const sameYear = formatInTimeZone(at, timeZone, "yyyy") === thisYear;
  return formatInTimeZone(at, timeZone, sameYear ? "EEE, MMM d" : "EEE, MMM d, yyyy");
}

/** A calendar day ("2026-10-31") as "Sat, Oct 31", with no zone shift; the year as dayWords. */
export function localDayWords(day: string, now: Date): string {
  const [y, m, d] = day.split("-").map(Number);
  if (!y || !m || !d) return day;
  return dayWords(new Date(Date.UTC(y, m - 1, d, 12)), "UTC", now);
}

/**
 * A calendar day as "Sat, Oct 31", never with the year: for a run of days
 * from today (the dashboard's upcoming strip and list), which name them alike.
 */
export function shortDayWords(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  if (!y || !m || !d) return day;
  return formatInTimeZone(new Date(Date.UTC(y, m - 1, d, 12)), "UTC", "EEE, MMM d");
}

/** "2026-10" → "October 2026". */
export function monthWords(month: string): string {
  return `${monthName(month)} ${month.slice(0, 4)}`;
}

/** "2026-10" → "October". No zone can shift it. */
export function monthName(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return formatInTimeZone(new Date(Date.UTC(y, m - 1, 1)), "UTC", "MMMM");
}

/** "9:00 AM". */
export function timeWords(at: Date, timeZone: string): string {
  return formatInTimeZone(at, timeZone, "h:mm a");
}

/** "9:00 AM–5:00 PM"; a range into another day names it: "9:00 PM–Thu 2:00 AM". */
export function timeRange(startsAt: Date, endsAt: Date, timeZone: string): string {
  const sameDay =
    formatInTimeZone(startsAt, timeZone, "yyyy-MM-dd") ===
    formatInTimeZone(endsAt, timeZone, "yyyy-MM-dd");
  const end = sameDay
    ? timeWords(endsAt, timeZone)
    : `${formatInTimeZone(endsAt, timeZone, "EEE")} ${timeWords(endsAt, timeZone)}`;
  return `${timeWords(startsAt, timeZone)}–${end}`;
}
