import { formatInTimeZone } from "date-fns-tz";
import type { InquiryCloseReason, InquiryStatus, RegionId } from "@/shared/domain/values";

/**
 * The words a lead's screens use for the inquiry value lists, and its dates.
 * Pure and client-safe. Times show in the team's own zone (Miami), the same
 * on the server and in the browser, so a page never hydrates differently.
 */

export const TEAM_TIMEZONE = "America/New_York";

export const INQUIRY_STATUS_LABELS: Record<InquiryStatus, string> = {
  NEW: "New",
  REPLIED: "Replied",
  CONVERTED: "Became a trip",
  CLOSED: "Closed",
};

export const CLOSE_REASON_LABELS: Record<InquiryCloseReason, string> = {
  NO_ANSWER: "No answer",
  NOT_A_FIT: "Not a fit",
  DATE_NOT_AVAILABLE: "Date not available",
  PRICE: "Price",
  WENT_ELSEWHERE: "Went elsewhere",
  SPAM: "Spam",
  DUPLICATE: "Duplicate",
  OTHER: "Other",
};

export const REGION_LABELS: Record<RegionId, string> = {
  miami: "Miami",
  chicago: "Chicago",
  connecticut: "Connecticut",
  greece: "Greece",
};

/**
 * A LocalDate ("2026-11-07") as "Sat, Nov 7", with the year only when it
 * isn't this year ("Sat, Jan 2, 2027"), and no time zone shift.
 */
export function localDateLabel(date: string, now: Date): string {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return date;
  const sameYear = y === Number(formatInTimeZone(now, TEAM_TIMEZONE, "yyyy"));
  return formatInTimeZone(
    new Date(Date.UTC(y, m - 1, d, 12)),
    "UTC",
    sameYear ? "EEE, MMM d" : "EEE, MMM d, yyyy"
  );
}

/** Today on the team's calendar ("2026-10-30"), to compare with a LocalDate. */
export function teamToday(now: Date): string {
  return formatInTimeZone(now, TEAM_TIMEZONE, "yyyy-MM-dd");
}
