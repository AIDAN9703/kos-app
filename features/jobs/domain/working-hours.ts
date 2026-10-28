import { addDays, atLocalMinutes, localDate, startOfLocalDay } from "@/shared/domain/local-time";

/**
 * Working hours (PORTALS 7.7.6): 9 AM to 6 PM in the team's zone, every day
 * of the week, since charters run on weekends. "4 working hours after a no"
 * counts only those hours. Pure.
 */
export const WORKING_DAY = { startMinutes: 9 * 60, endMinutes: 18 * 60 } as const;

const MINUTE_MS = 60_000;

/** The moment `hours` working hours after `from`, in `timezone`. */
export function addWorkingHours(from: Date, hours: number, timezone: string): Date {
  let left = Math.max(0, hours) * 60 * MINUTE_MS;
  if (left === 0) return from;
  let day = localDate(from, timezone);
  let cursor = from;
  // A year of days is far more than any count of hours here needs.
  for (let i = 0; i < 366; i++) {
    const open = atLocalMinutes(day, WORKING_DAY.startMinutes, timezone).getTime();
    const close = atLocalMinutes(day, WORKING_DAY.endMinutes, timezone).getTime();
    const begin = Math.max(cursor.getTime(), open);
    if (begin < close) {
      if (close - begin >= left) return new Date(begin + left);
      left -= close - begin;
    }
    day = addDays(day, 1);
    cursor = startOfLocalDay(day, timezone);
  }
  return cursor;
}

/** An owner's no goes to all admins once nobody has acted on it for this long (PORTALS 7.7.6). */
export const DECLINE_ESCALATION_WORKING_HOURS = 4;

/** When a no nobody acted on goes to all admins: 4 working hours after it, in the team's zone. */
export function declineEscalatesAt(declinedAt: Date, timezone: string): Date {
  return addWorkingHours(declinedAt, DECLINE_ESCALATION_WORKING_HOURS, timezone);
}
