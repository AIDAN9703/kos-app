import { enUS } from "date-fns/locale/en-US";
import { formatInTimeZone } from "date-fns-tz";
import { TEAM_TIMEZONE } from "./local-time";

/**
 * How a time says whose clock it is on. Three rules cover every screen, email and text:
 * - Guests and owners may be anywhere, so a time they read always names its zone (withZone).
 * - Staff work on the team's clock. A boat's time names its zone only when the boat's clock
 *   differs from the team's at that moment (withZoneIfAway).
 * - A deadline staff act on, and when something happened, are on the team's clock (teamTime).
 */

/** "America/Santo_Domingo" → "Santo Domingo". */
export const zoneCity = (timezone: string): string =>
  timezone.split("/").at(-1)!.replaceAll("_", " ");

/** The offset from UTC at the moment ("-05:00"): two zones with the same one show the same time. */
const offset = (at: Date, timezone: string) => formatInTimeZone(at, timezone, "xxx");

/** True when both clocks read the same at that moment (Nassau and Miami always, Santo Domingo in summer). */
export function sameClock(at: Date, a: string, b: string): boolean {
  return a === b || offset(at, a) === offset(at, b);
}

/**
 * "EST", "CDT" or "AST"; "Athens time" where US English has no short name for the zone. In US
 * English whatever the browser's language, so a page reads the same there as on the server.
 */
export function zoneLabel(at: Date, timezone: string): string {
  const short = formatInTimeZone(at, timezone, "zzz", { locale: enUS });
  if (/^[A-Z]{2,5}$/.test(short) && short !== "GMT") return short;
  return `${zoneCity(timezone)} time`;
}

/** The moment on the zone's clock, with its name: "Fri 2:15 PM EST". For guests and owners. */
export function withZone(at: Date, timezone: string, pattern: string): string {
  return `${formatInTimeZone(at, timezone, pattern)} ${zoneLabel(at, timezone)}`;
}

/** The same for staff: the zone's name only when the boat's clock isn't the team's. */
export function withZoneIfAway(at: Date, timezone: string, pattern: string): string {
  const away = awayZone(at, timezone);
  return `${formatInTimeZone(at, timezone, pattern)}${away ? ` ${away}` : ""}`;
}

/** "CST" when the clock isn't the team's at that moment, else null. */
export function awayZone(at: Date, timezone: string): string | null {
  return sameClock(at, timezone, TEAM_TIMEZONE) ? null : zoneLabel(at, timezone);
}

/**
 * A deadline staff act on, on the team's clock. It names the zone when the boat is on another one
 * (`boatTimezone`), where the reader could take it for the boat's time: "2:00 PM EST".
 */
export function teamTime(at: Date, pattern: string, boatTimezone: string = TEAM_TIMEZONE): string {
  const time = formatInTimeZone(at, TEAM_TIMEZONE, pattern);
  return awayZone(at, boatTimezone) ? `${time} ${zoneLabel(at, TEAM_TIMEZONE)}` : time;
}
