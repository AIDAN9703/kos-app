import { formatInTimeZone } from "date-fns-tz";
import { TEAM_TIMEZONE } from "@/features/inquiries/components/inquiry-presentation";

/** "Nov 5" this year, "Nov 5, 2025" otherwise, in the team's zone (the same on the server and in the browser). */
export function shortDate(at: Date | null, now: Date): string | null {
  if (!at) return null;
  const sameYear = formatInTimeZone(at, TEAM_TIMEZONE, "yyyy") === formatInTimeZone(now, TEAM_TIMEZONE, "yyyy");
  return formatInTimeZone(at, TEAM_TIMEZONE, sameYear ? "MMM d" : "MMM d, yyyy");
}

/** "Oct 22, 2026" in the team's zone. */
export function longDate(at: Date): string {
  return formatInTimeZone(at, TEAM_TIMEZONE, "MMM d, yyyy");
}

/** A phone number as a tel: link (digits and a leading +). */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
