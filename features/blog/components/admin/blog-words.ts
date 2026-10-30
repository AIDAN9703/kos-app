import { formatInTimeZone } from "date-fns-tz";
import { TEAM_TIMEZONE } from "@/features/inquiries/components/inquiry-presentation";

/**
 * How the admin names and dates posts. Pure and client-safe; dates read in
 * the team's zone, the same on the server and in the browser.
 */

/**
 * A post's title without the site name some carry for search engines
 * ("Five sandbars | KOS Yachts" → "Five sandbars"): the admin knows
 * whose blog it is.
 */
export function postHeadline(title: string): string {
  return title.replace(/\s*[|·–—-]\s*KOS Yachts\s*$/i, "").trim() || title;
}

/** "Wed, Oct 28", with the year when it isn't this one. */
export function postDay(at: Date | string, now = new Date()): string {
  const day = typeof at === "string" ? new Date(at) : at;
  const sameYear =
    formatInTimeZone(day, TEAM_TIMEZONE, "yyyy") === formatInTimeZone(now, TEAM_TIMEZONE, "yyyy");
  return formatInTimeZone(day, TEAM_TIMEZONE, sameYear ? "EEE, MMM d" : "EEE, MMM d, yyyy");
}
