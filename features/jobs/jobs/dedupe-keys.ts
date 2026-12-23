import type { LocalDate } from "@/shared/domain/local-time";

/**
 * The dedupe keys of the messages the jobs send (ARCHITECTURE section 7).
 * messaging's sendMessage and alertTeam send a key once, so a job can run
 * every 15 minutes and still mail each guest, owner and the team once.
 * The trip keys are also what tripsNeedingWork hands the jobs: a job sends
 * under the read's key only while it equals the one built here from the trip
 * as it is now (windows.ts).
 */
export const dedupeKeys = {
  notConfirmed: (tripId: string, startsAt: Date) =>
    `team:not_confirmed:${tripId}:${startsAt.toISOString()}`,
  /** A reschedule changes the start, so the details go again. */
  tripDetails: (tripBoatId: string, startsAt: Date) =>
    `trip_details:${tripBoatId}:${startsAt.toISOString()}`,
  balanceReminder: (tripId: string, dueDate: LocalDate) => `balance_reminder:${tripId}:${dueDate}`,
  balanceDue: (tripId: string, dueDate: LocalDate) => `balance_due:${tripId}:${dueDate}`,
  overdue: (tripId: string, dueDate: LocalDate) => `team:overdue:${tripId}:${dueDate}`,
  thankYou: (tripId: string) => `thank_you:${tripId}`,
  /** Once ever per person (rule 14.6). */
  welcome: (customerId: string) => `welcome:${customerId}`,
  /** Per trip boat and captain; a reschedule changes the start, so the reminder goes again. */
  captainTomorrow: (tripBoatId: string, captainUserId: string, startsAt: Date) =>
    `captain_tomorrow:${tripBoatId}:${captainUserId}:${startsAt.toISOString()}`,
  insurance: (boatId: string, expiry: LocalDate, audience: "owner" | "team") =>
    `insurance:${boatId}:${expiry}:${audience}`,
  /** `month` is "YYYY-MM". */
  ownerStatement: (ownerAccountId: string, month: string) =>
    `owner_statement:${ownerAccountId}:${month}`,
} as const;

/**
 * The key of one recipient's copy of a message sent to a list (owners, the
 * team): `<key>:to:<address>`, whatever the list's length, as alertTeam does.
 * A key that depended on the count would change when a second owner joined,
 * and mail the first one again.
 */
export function recipientKey(key: string, address: string): string {
  return `${key}:to:${address}`;
}
