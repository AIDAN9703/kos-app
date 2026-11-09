import { formatInTimeZone } from "date-fns-tz";
import { dayWords, timeWords } from "@/features/trips/components/shared/when-words";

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

/** Under a line: "2:14 PM" today, "Wed, Nov 5 · 2:14 PM" before. */
export function sentWords(at: Date, now: Date, timeZone: string): string {
  const time = timeWords(at, timeZone);
  return sameDay(at, now, timeZone) ? time : `${dayWords(at, timeZone, now)} · ${time}`;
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
