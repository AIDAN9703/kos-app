import { addDays, localDate, startOfLocalDay, type LocalDate } from "@/shared/domain/local-time";
import type { InquiryStatus } from "@/shared/domain/values";

/**
 * When the daily job closes a lead on its own (PORTALS 10.1 row 5), reason
 * "no answer": nothing has happened on it for 21 days, or the guest's date
 * passed with nothing since. A flexible date never closes it. Pure.
 */
export const LEAD_QUIET_DAYS = 21;

const DAY_MS = 86_400_000;

export type StaleLeadWhy = "QUIET" | "DATE_PASSED";

export interface StaleLeadFacts {
  status: InquiryStatus;
  /** The newest of the lead's own changes, its timeline events and its messages. */
  lastActivityAt: Date;
  preferredDate: LocalDate | null;
  dateFlexible: boolean;
  /** The lead's zone: its region's, else the team's. */
  timezone: string;
}

/** Why the lead should close now, or null while it's still alive. Only New and Replied leads close. */
export function staleLeadWhy(l: StaleLeadFacts, now: Date): StaleLeadWhy | null {
  if (l.status !== "NEW" && l.status !== "REPLIED") return null;
  if (l.preferredDate && !l.dateFlexible && l.preferredDate < localDate(now, l.timezone)) {
    // Something after the date (staff still talking to them) keeps it open.
    const dayAfter = startOfLocalDay(addDays(l.preferredDate, 1), l.timezone);
    if (l.lastActivityAt.getTime() < dayAfter.getTime()) return "DATE_PASSED";
  }
  return now.getTime() - l.lastActivityAt.getTime() >= LEAD_QUIET_DAYS * DAY_MS ? "QUIET" : null;
}

/** The timeline's line and the close note. */
export const STALE_LEAD_WORDS: Record<StaleLeadWhy, { summary: string; note: string }> = {
  QUIET: { summary: "Closed: no answer for 21 days", note: "No activity for 21 days." },
  DATE_PASSED: { summary: "Closed: the guest's date passed", note: "The date passed with no booking." },
};
