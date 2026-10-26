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

/** A LocalDate ("2026-11-07") as "Sat, Nov 7, 2026", with no time zone shift. */
export function localDateLabel(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return date;
  return formatInTimeZone(new Date(Date.UTC(y, m - 1, d, 12)), "UTC", "EEE, MMM d, yyyy");
}
