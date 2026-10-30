import { localDate, type LocalDate } from "@/shared/domain/local-time";

/** KOS's home clock (Miami), where staff pick the day. */
const HOME_ZONE = "America/New_York";

/**
 * A license expiry day as the moment it's stored: midday UTC. That reads as
 * the same day on every clock from UTC-11 to UTC+11, so on every boat's zone
 * (Honolulu and Anchorage to Athens and Singapore) and on KOS's own; midday
 * on Miami's clock read as the next day in Singapore, and midnight UTC (the
 * old "Make a captain") as the evening before in Miami, a day early (schema
 * review 4.1). The trip checks compare days on the trip's own clock
 * (captain-checks.ts, captain-fit.ts), so a license that runs out on a day
 * covers that whole day.
 */
export function licenseExpiryAt(day: LocalDate): Date {
  return new Date(`${day}T12:00:00.000Z`);
}

/**
 * The stored expiry as its day ("2027-03-31"), on KOS's home clock: the day
 * staff picked, and for an expiry saved the old way, the day Miami's trip
 * checks hold it to.
 */
export function licenseExpiryDay(at: Date): LocalDate {
  return localDate(at, HOME_ZONE);
}

/** Today on KOS's home clock, to compare an expiry day with. */
export function homeToday(now: Date): LocalDate {
  return localDate(now, HOME_ZONE);
}
