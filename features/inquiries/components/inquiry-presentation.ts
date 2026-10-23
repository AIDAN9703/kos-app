import { formatInTimeZone } from "date-fns-tz";
import type {
  ContactMethod,
  InquiryCloseReason,
  InquiryStatus,
  RegionId,
} from "@/shared/domain/values";

/**
 * The words the inbox uses for the inquiry value lists, and its time labels.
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

export const CONTACT_METHOD_LABELS: Record<ContactMethod, string> = {
  PHONE: "Phone",
  EMAIL: "Email",
  SMS: "Text",
  IN_PERSON: "In person",
  OTHER: "Other",
};

export const REGION_LABELS: Record<RegionId, string> = {
  miami: "Miami",
  chicago: "Chicago",
  connecticut: "Connecticut",
  greece: "Greece",
};

/** "Oct 22, 3:14 PM" in the team's zone (the year when it isn't this one). */
export function teamTime(at: Date, now: Date): string {
  const sameYear = formatInTimeZone(at, TEAM_TIMEZONE, "yyyy") === formatInTimeZone(now, TEAM_TIMEZONE, "yyyy");
  return formatInTimeZone(at, TEAM_TIMEZONE, sameYear ? "MMM d, h:mm a" : "MMM d, yyyy, h:mm a");
}

/** "just now", "12 min ago", "3 h ago", "2 days ago", then the date. */
export function timeAgo(at: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return days === 1 ? "yesterday" : `${days} days ago`;
  return teamTime(at, now);
}

/** "Reply in 5 h", "Reply overdue by 2 h": the 24-hour promise (rule 5.3). Null once replied. */
export function replyLabel(
  i: { status: InquiryStatus; firstRepliedAt: Date | null; replyDueAt: Date },
  now: Date
): { text: string; overdue: boolean } | null {
  if (i.status !== "NEW" || i.firstRepliedAt !== null) return null;
  const minutes = Math.round((i.replyDueAt.getTime() - now.getTime()) / 60_000);
  const span = (m: number) => (m < 60 ? `${Math.max(1, m)} min` : `${Math.round(m / 60)} h`);
  return minutes >= 0
    ? { text: `Reply within ${span(minutes)}`, overdue: false }
    : { text: `Reply overdue by ${span(-minutes)}`, overdue: true };
}

/** A LocalDate ("2026-11-07") as "Sat, Nov 7, 2026", with no time zone shift. */
export function localDateLabel(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return date;
  return formatInTimeZone(new Date(Date.UTC(y, m - 1, d, 12)), "UTC", "EEE, MMM d, yyyy");
}
