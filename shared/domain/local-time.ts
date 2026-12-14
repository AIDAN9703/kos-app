import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

/** A calendar date, "YYYY-MM-DD", in a region's time zone. */
export type LocalDate = string;

/** A calendar month, "YYYY-MM". */
export type LocalMonth = string;

/** The team's own clock (Miami), where the desk is, never the server's. */
export const TEAM_TIMEZONE = "America/New_York";

/**
 * The zone for a trip or boat that knows none (a boat with no region can't be
 * live). The data migration's fallback too.
 */
export const DEFAULT_TIMEZONE = TEAM_TIMEZONE;

const DAY_MS = 86_400_000;
const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const knownZones = new Set<string>();

/** Midnight UTC of the date, as epoch ms. Throws on anything that isn't a real date. */
function utcMidnight(d: LocalDate): number {
  const m = LOCAL_DATE.exec(d);
  const ms = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== d) {
    throw new RangeError(`Not a date (YYYY-MM-DD): ${d}`);
  }
  return ms;
}

function fromUtcMidnight(ms: number): LocalDate {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Throws on an unknown IANA zone; date-fns-tz would silently return an Invalid Date. */
function assertZone(timezone: string): void {
  if (knownZones.has(timezone)) return;
  try {
    if (!timezone) throw new Error("empty");
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
  } catch {
    throw new RangeError(`Unknown time zone: ${timezone || "(empty)"}`);
  }
  knownZones.add(timezone);
}

function assertInstant(at: Date): void {
  if (!(at instanceof Date) || Number.isNaN(at.getTime())) {
    throw new RangeError("Not a valid time");
  }
}

/** Throws RangeError unless n is a safe integer. */
export function assertWhole(n: number, what: string): void {
  if (!Number.isSafeInteger(n)) throw new RangeError(`${what} must be a whole number, got ${n}`);
}

/** The calendar date at this moment in the zone. */
export function localDate(at: Date, timezone: string): LocalDate {
  assertInstant(at);
  assertZone(timezone);
  return formatInTimeZone(at, timezone, "yyyy-MM-dd");
}

/** Today on the team's calendar ("2026-10-30"), to compare with a LocalDate. */
export function teamToday(now: Date): LocalDate {
  return localDate(now, TEAM_TIMEZONE);
}

/** Calendar arithmetic: no clock or zone involved, so DST never shifts it. */
export function addDays(d: LocalDate, days: number): LocalDate {
  assertWhole(days, "days");
  return fromUtcMidnight(utcMidnight(d) + days * DAY_MS);
}

/** The month `by` months from "YYYY-MM" ("2026-12", 1 → "2027-01"). */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const index = y * 12 + (m - 1) + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** "2026-10-31" → "2026-10". */
export function monthOf(d: LocalDate): LocalMonth {
  return d.slice(0, 7);
}

/** The month at this moment in the zone. */
export function localMonth(at: Date, timezone: string): LocalMonth {
  return monthOf(localDate(at, timezone));
}

/** The `count` months ending with `last`, oldest first. */
export function monthsEndingWith(last: LocalMonth, count: number): LocalMonth[] {
  return Array.from({ length: count }, (_, i) => shiftMonth(last, i + 1 - count));
}

/** "2026-11" → its first day and the next month's: the half-open range ["2026-11-01", "2026-12-01"). */
export function monthDays(month: LocalMonth): { first: LocalDate; next: LocalDate } {
  return { first: `${month}-01`, next: `${shiftMonth(month, 1)}-01` };
}

/** True for "YYYY-MM" with a real month. */
export function isMonth(value: unknown): value is LocalMonth {
  return typeof value === "string" && LOCAL_MONTH.test(value);
}

/** A day staff picked ("paid on"), stored as midday UTC: the same calendar day in every region. */
export function middayUtc(day: LocalDate): Date {
  return new Date(`${day}T12:00:00Z`);
}

/** a − b, in calendar days. */
export function diffDays(a: LocalDate, b: LocalDate): number {
  return Math.round((utcMidnight(a) - utcMidnight(b)) / DAY_MS);
}

/** The moment the date starts in the zone (local midnight). */
export function startOfLocalDay(d: LocalDate, timezone: string): Date {
  return atLocalMinutes(d, 0, timezone);
}

/** The last second of the day on that clock: insurance that ends "on" a date covers it. */
export function endOfLocalDay(d: LocalDate, timezone: string): Date {
  return new Date(startOfLocalDay(addDays(d, 1), timezone).getTime() - 1000);
}

/**
 * The moment the wall clock in the zone shows `minutes` after the date's
 * midnight. 1440 is the next midnight, and negative values count back. A time
 * that a DST change skips or repeats resolves as date-fns-tz resolves it.
 */
export function atLocalMinutes(d: LocalDate, minutes: number, timezone: string): Date {
  assertWhole(minutes, "minutes");
  assertZone(timezone);
  const dayOffset = Math.floor(minutes / 1440);
  const rest = minutes - dayOffset * 1440;
  const hh = String(Math.floor(rest / 60)).padStart(2, "0");
  const mm = String(rest % 60).padStart(2, "0");
  return fromZonedTime(`${addDays(d, dayOffset)}T${hh}:${mm}:00`, timezone);
}

/** The wall-clock time in the zone, as whole minutes after local midnight (0–1439). */
export function minutesAfterLocalMidnight(at: Date, timezone: string): number {
  assertInstant(at);
  assertZone(timezone);
  const [h, m] = formatInTimeZone(at, timezone, "HH:mm").split(":").map(Number);
  return h * 60 + m;
}
