import type { LocalDate } from "@/shared/domain/local-time";
import type { RuleViolation } from "@/shared/lib/errors";

/**
 * What a payment-schedule change may do without trip:pay-later. A trip that
 * pays later is an admin's call, with a written reason (rules 6.2 and 13).
 * Operations set the schedule too (trip:set-schedule), so for them the
 * schedule can't become a quiet pay later:
 * - the deposit can't go below the usual one (the policy's), nor below the
 *   trip's own when an admin set it lower: a token deposit would reserve
 *   the boat. Raising it, and putting a raise back, is fine;
 * - the balance can't be due after the trip's first day: it would only show
 *   overdue once the boat has sailed. Moving the date earlier is fine, and
 *   so is moving it later up to and including the first day (rule 8.1:
 *   staff may extend an overdue balance). Moving the trip itself earlier
 *   can't get round it either (movedTripRefusals). A trip an admin already
 *   put on pay later (`onPayLater`) has no such limit: its due date makes
 *   nothing overdue and sends no reminder, so there's nothing to guard.
 * Admins and super admins (trip:pay-later) aren't limited. Brokers never
 * reach the schedule (no trip:set-schedule), but moving their own trip
 * before it's booked is held to movedTripRefusals like Operations. Pure and
 * client-safe.
 */

export const DEPOSIT_LOWER_REFUSED = "Only an admin can set a deposit that low.";

export const DUE_AFTER_TRIP_REFUSED =
  "The balance can't be due after the trip starts. An admin can put a trip on pay later.";

/**
 * Said when moving a trip (or adding an earlier boat) would leave its balance
 * due after it starts, to someone who can change the due date (Operations).
 */
export const DUE_AFTER_MOVED_TRIP_REFUSED =
  "The balance would be due after the trip starts. Move the due date earlier first, or ask an admin.";

/** The same, to someone who can't change the due date (a broker, on their own trip). */
export const DUE_AFTER_MOVED_TRIP_ASK_TEAM =
  "The balance would be due after the trip starts. Ask the KOS team to change the due date first.";

/** A trip's schedule as the guest meets it. */
export interface ScheduleTerms {
  depositBps: number;
  /** When the balance is due (balanceDueDate: the override, else the default); null with no boat. */
  dueDate: LocalDate | null;
}

/**
 * The lowest deposit without pay later: the usual one (`normalDepositBps`,
 * the policy's), or the trip's own when an admin set it lower.
 */
function depositFloor(nowBps: number, normalDepositBps: number): number {
  return Math.min(nowBps, normalDepositBps);
}

/**
 * Why this change is refused, or [] when it may go ahead. `firstDay` is the
 * trip's first day in its region's time zone (ScheduleFacts'
 * firstStartLocalDate). With no first day nothing can be judged, so a due
 * date may only stay or move earlier. `normalDepositBps` is the policy's
 * deposit (Settings). `onPayLater`: an admin already put the trip on pay
 * later, so its due date isn't limited (the deposit still is).
 */
export function scheduleRefusals(i: {
  mayPayLater: boolean;
  onPayLater: boolean;
  firstDay: LocalDate | null;
  normalDepositBps: number;
  before: ScheduleTerms;
  after: ScheduleTerms;
}): RuleViolation[] {
  if (i.mayPayLater) return [];
  const refused: RuleViolation[] = [];
  if (i.after.depositBps < depositFloor(i.before.depositBps, i.normalDepositBps)) {
    refused.push({ code: "DEPOSIT_LOWER", message: DEPOSIT_LOWER_REFUSED, hard: true });
  }
  const due = i.after.dueDate;
  const movesLater = due !== null && (i.before.dueDate === null || due > i.before.dueDate);
  if (!i.onPayLater && movesLater && (i.firstDay === null || due > i.firstDay)) {
    refused.push({ code: "DUE_AFTER_TRIP", message: DUE_AFTER_TRIP_REFUSED, hard: true });
  }
  return refused;
}

/**
 * The same limits as a range, for the schedule editor: the lowest deposit and
 * the latest due date this viewer may pick (null: no limit). The lowest is
 * the usual deposit, or the trip's own when an admin set it lower. The
 * latest is the trip's first day, or the due date it has now when an admin
 * already set one after it (moving that earlier is fine); none on a trip
 * already on pay later (`onPayLater`).
 */
export function scheduleLimits(i: {
  mayPayLater: boolean;
  onPayLater: boolean;
  firstDay: LocalDate | null;
  normalDepositBps: number;
  now: ScheduleTerms;
}): { minDepositBps: number | null; latestDueOn: LocalDate | null } {
  if (i.mayPayLater) return { minDepositBps: null, latestDueOn: null };
  const { dueDate } = i.now;
  const latest = i.onPayLater
    ? null
    : i.firstDay === null || (dueDate !== null && dueDate > i.firstDay)
      ? dueDate
      : i.firstDay;
  return { minDepositBps: depositFloor(i.now.depositBps, i.normalDepositBps), latestDueOn: latest };
}

/**
 * A trip that moved, or was given an earlier boat (updateTripDetails,
 * addTripBoat), without trip:pay-later (Operations, and a broker on their
 * own trip): its due-date override (`dueOn`, balance_due_on) can't end up
 * after the new first day, whoever set it, or setting the date to the first
 * day and then moving the trip earlier would be the same quiet pay later.
 * Only a date that was already after the old first day stands (an admin's
 * choice). Without an override the due date moves with the trip
 * (balance_due_days before it), so there's nothing to judge; nor with no
 * first day after. `maySetSchedule` (trip:set-schedule) picks the words:
 * Operations can move the due date themselves, a broker asks the KOS team.
 */
export function movedTripRefusals(i: {
  mayPayLater: boolean;
  maySetSchedule: boolean;
  dueOn: LocalDate | null;
  firstDayBefore: LocalDate | null;
  firstDayAfter: LocalDate | null;
}): RuleViolation[] {
  if (i.mayPayLater || i.dueOn === null || i.firstDayAfter === null) return [];
  if (i.dueOn <= i.firstDayAfter) return [];
  if (i.firstDayBefore !== null && i.dueOn > i.firstDayBefore) return [];
  const message = i.maySetSchedule ? DUE_AFTER_MOVED_TRIP_REFUSED : DUE_AFTER_MOVED_TRIP_ASK_TEAM;
  return [{ code: "DUE_AFTER_TRIP", message, hard: true }];
}
