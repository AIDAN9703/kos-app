import { addDays, addMonths, endOfMonth, endOfWeek, format, parse, startOfMonth, startOfWeek } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";

/**
 * Calendar math for the admin calendar (a month on the trips board, two
 * weeks on the desk), shared by the server (what to load) and the grid
 * (which days to draw). Months are "YYYY-MM"; days are "yyyy-MM-dd" calendar
 * dates. Adapted from the old bookings calendar's helpers.
 */

/** The company's own clock (Miami): which month and week "now" is in. */
export const COMPANY_TIMEZONE = "America/New_York";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function firstOf(month: string) {
  return parse(`${month}-01`, "yyyy-MM-dd", new Date());
}

/** ?month= when it's a real month, else the current one in company time. */
export function resolveMonth(param: string | null | undefined, now: Date): string {
  return param && MONTH.test(param) ? param : formatInTimeZone(now, COMPANY_TIMEZONE, "yyyy-MM");
}

export function shiftMonth(month: string, by: number): string {
  return format(addMonths(firstOf(month), by), "yyyy-MM");
}

export function monthTitle(month: string): string {
  return format(firstOf(month), "MMMM yyyy");
}

/** The days the grid shows: whole weeks around the month, Sunday first. */
export function monthGridDays(month: string): string[] {
  const first = firstOf(month);
  const last = endOfWeek(endOfMonth(first));
  const days: string[] = [];
  for (let day = startOfWeek(startOfMonth(first)); day <= last; day = addDays(day, 1)) {
    days.push(format(day, "yyyy-MM-dd"));
  }
  return days;
}

/** Whole weeks from the start of this week (company time), Sunday first. */
export function weekGridDays(now: Date, weeks: number): string[] {
  const today = parse(formatInTimeZone(now, COMPANY_TIMEZONE, "yyyy-MM-dd"), "yyyy-MM-dd", new Date());
  const first = startOfWeek(today);
  return Array.from({ length: weeks * 7 }, (_, i) => format(addDays(first, i), "yyyy-MM-dd"));
}

/**
 * What to load for a grid of days: UTC bounds with a day of slack on each
 * side, so a trip near midnight lands on its boat's local day whatever the
 * zone.
 */
export function gridQueryRange(days: string[]): { from: Date; to: Date } {
  // Plain UTC arithmetic: date-fns' addDays steps in the machine's zone, which shifts an hour across DST.
  const DAY_MS = 86_400_000;
  return {
    from: new Date(Date.parse(`${days[0]}T00:00:00Z`) - DAY_MS),
    to: new Date(Date.parse(`${days[days.length - 1]}T00:00:00Z`) + 2 * DAY_MS),
  };
}

/** The next calendar day of a "yyyy-MM-dd" date. */
export function nextDay(day: string): string {
  return format(addDays(parse(day, "yyyy-MM-dd", new Date()), 1), "yyyy-MM-dd");
}
