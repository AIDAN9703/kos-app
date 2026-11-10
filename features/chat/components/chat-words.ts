import { formatInTimeZone } from "date-fns-tz";
import { dayWords, timeWords } from "@/features/trips/components/shared/when-words";
import { formatBoatWhen } from "@/features/trips/trip-presentation";

/**
 * When a line was posted, on the trip's clock, the same on the server and in
 * the browser so the page never hydrates differently.
 */

const dayOf = (at: Date, timeZone: string) => formatInTimeZone(at, timeZone, "yyyy-MM-dd");

const sameDay = (a: Date, b: Date, timeZone: string) => dayOf(a, timeZone) === dayOf(b, timeZone);

/** The calendar day before "2026-11-07", by the calendar: a clock change never skips one. */
function dayBefore(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

/** In an inbox: "2:14 PM" today, "Wed, Nov 5" before. */
export function lastWords(at: Date, now: Date, timeZone: string): string {
  return sameDay(at, now, timeZone) ? timeWords(at, timeZone) : dayWords(at, timeZone, now);
}

/** Between a thread's days: "Today", "Yesterday", else "Wed, Nov 5". */
export function dayDividerWords(at: Date, now: Date, timeZone: string): string {
  const day = dayOf(at, timeZone);
  const today = dayOf(now, timeZone);
  if (day === today) return "Today";
  if (day === dayBefore(today)) return "Yesterday";
  return dayWords(at, timeZone, now);
}

/**
 * Under a conversation's title: "Thu, Nov 12, 6:00–10:00 AM", the meridiem
 * once when both ends share it ("Thu, Nov 12, 11:00 AM–1:00 PM" when they
 * don't). A trip into another day reads as formatBoatWhen says it.
 */
export function whenWords(startsAt: Date, endsAt: Date, timeZone: string, now: Date): string {
  if (!sameDay(startsAt, endsAt, timeZone)) {
    return formatBoatWhen(startsAt, endsAt, timeZone, { tight: true });
  }
  const half = (at: Date) => formatInTimeZone(at, timeZone, "a");
  const start = formatInTimeZone(startsAt, timeZone, "h:mm");
  const from = half(startsAt) === half(endsAt) ? start : `${start} ${half(startsAt)}`;
  return `${dayWords(startsAt, timeZone, now)}, ${from}–${timeWords(endsAt, timeZone)}`;
}

/** When a trip starts, for the team's conversation: "Thu, Nov 12, 6:00 AM". */
export function startWords(at: Date, timeZone: string, now: Date): string {
  return `${dayWords(at, timeZone, now)}, ${timeWords(at, timeZone)}`;
}
