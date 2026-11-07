import { formatInTimeZone } from "date-fns-tz";
import { dayWords, timeWords } from "@/features/trips/components/shared/when-words";

/**
 * When a line was posted, on the trip's clock, the same on the server and in
 * the browser so the page never hydrates differently.
 */

const sameDay = (a: Date, b: Date, timeZone: string) =>
  formatInTimeZone(a, timeZone, "yyyy-MM-dd") === formatInTimeZone(b, timeZone, "yyyy-MM-dd");

/** Under a line: "2:14 PM" today, "Wed, Nov 5 · 2:14 PM" before. */
export function sentWords(at: Date, now: Date, timeZone: string): string {
  const time = timeWords(at, timeZone);
  return sameDay(at, now, timeZone) ? time : `${dayWords(at, timeZone, now)} · ${time}`;
}

/** In an inbox: "2:14 PM" today, "Wed, Nov 5" before. */
export function lastWords(at: Date, now: Date, timeZone: string): string {
  return sameDay(at, now, timeZone) ? timeWords(at, timeZone) : dayWords(at, timeZone, now);
}
