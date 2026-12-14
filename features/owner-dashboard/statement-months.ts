import { localMonth, shiftMonth } from "@/shared/domain/local-time";
import { monthWords } from "@/shared/domain/when-words";

/**
 * Earnings' "Download a monthly statement" (PORTALS 9.12): which months it
 * offers, and when a month's statement can be had. Pure.
 */

/** How many months back the download goes. */
export const STATEMENT_MONTHS_BACK = 24;

/**
 * A month is over once it's over in every region, as the 1st's statement
 * email waits for too. With no regions, UTC's month.
 */
export function monthIsOver(month: string, now: Date, timezones: readonly string[]): boolean {
  const zones = timezones.length > 0 ? timezones : ["UTC"];
  return zones.every((tz) => localMonth(now, tz) > month);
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
  const first = localMonth(i.earliest, i.timezone);
  const options: { value: string; label: string }[] = [];
  let month = shiftMonth(localMonth(i.now, i.timezone), -1);
  while (month >= first && options.length < STATEMENT_MONTHS_BACK) {
    options.push({ value: month, label: monthWords(month) });
    month = shiftMonth(month, -1);
  }
  return options;
}

/** The downloaded file's name: "kos-yachts-statement-2026-10.html". */
export function statementFileName(month: string): string {
  return `kos-yachts-statement-${month}.html`;
}
