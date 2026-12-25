import { formatInTimeZone } from "date-fns-tz";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { dayWords, timeWords } from "@/shared/domain/when-words";
import { withZone, withZoneIfAway, zoneLabel } from "@/shared/domain/zone";
import { formatBoatWhen } from "@/features/trips/trip-presentation";
import type { ChatSide } from "../domain/chat-access";

/**
 * When a line was posted, on its reader's clock (readerClock), and when the
 * trip is, on the trip's. Both are the same on the server and in the browser,
 * so the page never hydrates differently.
 */

/** The clock a side reads its lines on: the team its own, wherever the boat is; the guest their trip's. */
export function readerClock(side: ChatSide, tripTimezone: string): string {
  return side === "team" ? TEAM_TIMEZONE : tripTimezone;
}

const dayOf = (at: Date, timeZone: string) => formatInTimeZone(at, timeZone, "yyyy-MM-dd");

const sameDay = (a: Date, b: Date, timeZone: string) => dayOf(a, timeZone) === dayOf(b, timeZone);

/** The calendar day before "2026-11-07", by the calendar: a clock change never skips one. */
function dayBefore(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

/** A line's time: "2:14 PM" for the team, "2:14 PM EST" for the guest, who may be anywhere. */
export function lineTime(at: Date, side: ChatSide, tripTimezone: string): string {
  const clock = readerClock(side, tripTimezone);
  return side === "guest" ? withZone(at, clock, "h:mm a") : timeWords(at, clock);
}

/** In an inbox: the line's time today, "Wed, Nov 5" before. */
export function lastWords(at: Date, now: Date, side: ChatSide, tripTimezone: string): string {
  const clock = readerClock(side, tripTimezone);
  return sameDay(at, now, clock) ? lineTime(at, side, tripTimezone) : dayWords(at, clock, now);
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
 * Under a guest's conversation's title: "Thu, Nov 12, 6:00–10:00 AM EST", the
 * meridiem once when both ends share it ("Thu, Nov 12, 11:00 AM–1:00 PM EST"
 * when they don't), and always the zone: the guest may be anywhere. A trip
 * into another day reads as formatBoatWhen says it.
 */
export function whenWords(startsAt: Date, endsAt: Date, timeZone: string, now: Date): string {
  if (!sameDay(startsAt, endsAt, timeZone)) {
    return formatBoatWhen(startsAt, endsAt, timeZone, { zone: true, tight: true });
  }
  const half = (at: Date) => formatInTimeZone(at, timeZone, "a");
  const start = formatInTimeZone(startsAt, timeZone, "h:mm");
  const from = half(startsAt) === half(endsAt) ? start : `${start} ${half(startsAt)}`;
  return `${dayWords(startsAt, timeZone, now)}, ${from}–${timeWords(endsAt, timeZone)} ${zoneLabel(endsAt, timeZone)}`;
}

/** When a trip starts, for the team's conversation: "Thu, Nov 12, 6:00 AM", "6:00 AM CST" off the team's clock. */
export function startWords(at: Date, timeZone: string, now: Date): string {
  return `${dayWords(at, timeZone, now)}, ${withZoneIfAway(at, timeZone, "h:mm a")}`;
}
