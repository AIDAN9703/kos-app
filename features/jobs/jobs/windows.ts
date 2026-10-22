import { localDate, type LocalDate } from "@/shared/domain/local-time";
import { RULES } from "@/shared/domain/policy";
import { BOOKED_STAGES, type TripStage } from "@/shared/domain/values";
import type { Cents } from "@/shared/money";
import { dedupeKeys } from "./dedupe-keys";

/**
 * When each job acts (ARCHITECTURE section 8). Pure: the clock is passed in.
 *
 * The trip jobs act on what trips' tripsNeedingWork found. That read is the
 * one home of each trip window: how far ahead or back, from what local hour,
 * for how many days, and the lookback that keeps a first run from mailing
 * out history. Each item it returns carries the key its message dedupes on.
 * A job re-checks only that the trip is still in the state the read saw, and
 * that the key is still the one section 7 builds from the trip as it is now:
 * a reschedule or a moved due date in between changes it, and the next run
 * picks up the new one.
 */

const DAY_MS = 86_400_000;

/** The first start and the last end of the boats still on the trip; null when none is left. */
export function tripSpan(
  boats: readonly { startsAt: Date; endsAt: Date; removedAt: Date | null }[]
): { firstStartAt: Date; lastEndAt: Date } | null {
  const active = boats.filter((b) => b.removedAt === null);
  if (active.length === 0) return null;
  return {
    firstStartAt: new Date(Math.min(...active.map((b) => b.startsAt.getTime()))),
    lastEndAt: new Date(Math.max(...active.map((b) => b.endsAt.getTime()))),
  };
}

/** Rule 6.3: still Reserved (not yet Confirmed), and the key still names the trip's first start. */
export function notConfirmedStill(i: {
  tripId: string;
  dueKey: string;
  stage: TripStage;
  firstStartAt: Date | null;
}): boolean {
  return (
    i.stage === "RESERVED" &&
    i.firstStartAt !== null &&
    i.dueKey === dedupeKeys.notConfirmed(i.tripId, i.firstStartAt)
  );
}

/**
 * guest.trip_details: the trip is still Reserved or Confirmed, the boat is
 * still on it, and it still starts when the key says.
 */
export function tripDetailsStill(i: {
  dueKey: string;
  stage: TripStage;
  boat: { id: string; startsAt: Date; removedAt: Date | null };
}): boolean {
  return (
    (i.stage === "RESERVED" || i.stage === "CONFIRMED") &&
    i.boat.removedAt === null &&
    i.dueKey === dedupeKeys.tripDetails(i.boat.id, i.boat.startsAt)
  );
}

export type BalanceNotice =
  | { kind: "reminder"; dueDate: LocalDate }
  | { kind: "due"; dueDate: LocalDate }
  | { kind: "overdue"; dueDate: LocalDate };

const BALANCE_KEYS = {
  reminder: dedupeKeys.balanceReminder,
  due: dedupeKeys.balanceDue,
  overdue: dedupeKeys.overdue,
} as const;

/**
 * Rule 8.1: which balance message the read's key asks for (reminder: guest.
 * balance_reminder; due: guest.balance_due; overdue: the staff alert), while
 * the trip still owes it: booked, not on "pay later", the key's due date
 * still the trip's, and a balance left once money that's still clearing is
 * counted. A bank debit takes days to clear, and a guest who has paid the
 * balance that way is neither reminded nor reported.
 */
export function balanceNotice(i: {
  tripId: string;
  dueKey: string;
  stage: TripStage;
  payLater: boolean;
  dueDate: LocalDate | null;
  balanceCents: Cents;
  clearingCents: Cents;
}): BalanceNotice | null {
  if (i.dueDate === null || i.payLater || !BOOKED_STAGES.includes(i.stage)) return null;
  if (i.balanceCents <= 0 || i.clearingCents >= i.balanceCents) return null;
  for (const kind of ["reminder", "due", "overdue"] as const) {
    if (i.dueKey === BALANCE_KEYS[kind](i.tripId, i.dueDate)) return { kind, dueDate: i.dueDate };
  }
  return null;
}

/** guest.thank_you: still Completed, not a no-show, and the key is the trip's. */
export function thankYouStill(i: {
  tripId: string;
  dueKey: string;
  stage: TripStage;
  noShow: boolean;
}): boolean {
  return i.stage === "COMPLETED" && !i.noShow && i.dueKey === dedupeKeys.thankYou(i.tripId);
}

/** Rule 3.7: insurance that hasn't expired and ends within the reminder window. */
export function insuranceWindow(now: Date): { after: Date; until: Date } {
  return { after: now, until: new Date(now.getTime() + RULES.insuranceReminderDays * DAY_MS) };
}

/** "YYYY-MM" of a local date. */
export function monthOf(d: LocalDate): string {
  return d.slice(0, 7);
}

/** The month before "YYYY-MM". */
export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** The month after "YYYY-MM". */
function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

/**
 * Statements go out on the 1st, and still on the 2nd and 3rd: the lookback
 * that makes up a daily run missed on the 1st (an outage, a skipped cron).
 * The dedupe key (owner, month) keeps it to one statement each.
 */
export const STATEMENT_DAYS = 3;

/**
 * Rule 11.6: the month a statement covers, the month before. Only on days 1
 * to STATEMENT_DAYS, and only while every region is on the same date: then
 * last month is over everywhere. The daily job runs at 13:00 UTC, when all
 * four regions share a date. Null on any other day.
 */
export function statementMonth(now: Date, timezones: readonly string[]): string | null {
  const zones = timezones.length > 0 ? timezones : ["UTC"];
  const dates = zones.map((tz) => localDate(now, tz));
  if (!dates.every((d) => d === dates[0])) return null;
  const day = Number(dates[0].slice(8, 10));
  if (day < 1 || day > STATEMENT_DAYS) return null;
  return previousMonth(monthOf(dates[0]));
}

/**
 * A UTC range sure to hold every moment of the month in any time zone (a day
 * of slack each side). Rows are then narrowed by their region-local date.
 */
export function monthSearchRange(month: string): { from: Date; to: Date } {
  const from = Date.parse(`${month}-01T00:00:00Z`) - DAY_MS;
  const to = Date.parse(`${nextMonth(month)}-01T00:00:00Z`) + DAY_MS;
  return { from: new Date(from), to: new Date(to) };
}

/** The moment falls in the month in the zone. */
export function inLocalMonth(at: Date, timezone: string, month: string): boolean {
  return monthOf(localDate(at, timezone)) === month;
}
