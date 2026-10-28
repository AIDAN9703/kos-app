import { format, parseISO } from "date-fns";
import { localDate } from "@/shared/domain/local-time";

/**
 * Earnings' "Download a monthly statement" (PORTALS 9.12): which months it
 * offers, and when a month's statement can be had. Pure.
 */

/** How many months back the download goes. */
export const STATEMENT_MONTHS_BACK = 24;

/** "2026-10" → "October 2026". */
export function statementMonthLabel(month: string): string {
  return format(parseISO(`${month}-01`), "MMMM yyyy");
}

/** The month before "YYYY-MM". */
function monthBefore(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/**
 * A month is over once it's over in every region, as the 1st's statement
 * email waits for too. With no regions, UTC's month.
 */
export function monthIsOver(month: string, now: Date, timezones: readonly string[]): boolean {
  const zones = timezones.length > 0 ? timezones : ["UTC"];
  return zones.every((tz) => localDate(now, tz).slice(0, 7) > month);
}

/**
 * The months to offer, newest first: each month that's over on the owner's
 * clock, back to the month of their first charter or payout (`earliest`),
 * at most STATEMENT_MONTHS_BACK. None before anything happened.
 */
export function statementMonthOptions(i: {
  now: Date;
  timezone: string;
  earliest: Date | null;
}): { value: string; label: string }[] {
  if (!i.earliest) return [];
  const first = localDate(i.earliest, i.timezone).slice(0, 7);
  const options: { value: string; label: string }[] = [];
  let month = monthBefore(localDate(i.now, i.timezone).slice(0, 7));
  while (month >= first && options.length < STATEMENT_MONTHS_BACK) {
    options.push({ value: month, label: statementMonthLabel(month) });
    month = monthBefore(month);
  }
  return options;
}

/** The downloaded file's name: "kos-yachts-statement-2026-10.html". */
export function statementFileName(month: string): string {
  return `kos-yachts-statement-${month}.html`;
}
