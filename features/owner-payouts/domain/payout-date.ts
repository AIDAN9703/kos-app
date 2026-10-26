import {
  addDays,
  diffDays,
  localDate,
  startOfLocalDay,
  type LocalDate,
} from "@/shared/domain/local-time";

/**
 * When an owner is paid for a trip boat (rule 11.2, PORTALS 8.6): on the
 * first daily payout run of the local day after the trip's local end date,
 * in the trip's time zone. In Miami and Connecticut that's 10:00 AM EST or
 * 11:00 AM EDT, in Chicago an hour earlier. By date, never "24 hours after
 * the end": a trip ending at 2:00 PM on Saturday is paid on Sunday, not
 * Monday. Pure: the run, the screens and the tests all ask this module.
 */

/** The daily owner-payouts run's hour (UTC), as vercel.json schedules it. */
export const PAYOUT_RUN_HOUR_UTC = 15;

const DAY_MS = 86_400_000;

/** The trip's last local day. An end at exactly midnight belongs to the day before. */
export function lastLocalDay(endsAt: Date, timezone: string): LocalDate {
  return localDate(new Date(endsAt.getTime() - 1), timezone);
}

/** The local date the owner is paid on: the day after the trip's last local day. */
export function payoutDay(endsAt: Date, timezone: string): LocalDate {
  return addDays(lastLocalDay(endsAt, timezone), 1);
}

/** The first daily run at or after `at`. */
export function nextPayoutRun(at: Date): Date {
  const run = new Date(at.getTime());
  run.setUTCHours(PAYOUT_RUN_HOUR_UTC, 0, 0, 0);
  return run.getTime() < at.getTime() ? new Date(run.getTime() + DAY_MS) : run;
}

/** The run that pays it: the first one once its payout day has begun where the trip was. */
export function payoutRunAt(endsAt: Date, timezone: string): Date {
  return nextPayoutRun(startOfLocalDay(payoutDay(endsAt, timezone), timezone));
}

/**
 * The run at `now` pays it: its payout day has begun in the trip's zone. By
 * date, not by the run's minute, so a run that starts a moment early still
 * pays that day's trips.
 */
export function payoutDue(endsAt: Date, timezone: string, now: Date): boolean {
  return diffDays(localDate(now, timezone), payoutDay(endsAt, timezone)) >= 0;
}
