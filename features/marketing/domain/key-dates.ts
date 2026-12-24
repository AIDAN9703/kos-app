import { addDays, diffDays, type LocalDate } from "@/shared/domain/local-time";

/** Days worth planning marketing around: US holidays worked out by rule, and the Miami events we know the dates of. */

export interface KeyDate {
  /** "presidents-day-2027": what a brief sends back. */
  key: string;
  name: string;
  from: LocalDate;
  /** Its last day: the first one again for a single day. */
  to: LocalDate;
}

const iso = (year: number, month: number, day: number): LocalDate =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

const weekday = (d: LocalDate) => new Date(`${d}T00:00:00Z`).getUTCDay();

/** The nth Sunday (0), Monday (1)… of a month. */
function nth(year: number, month: number, day: number, n: number): LocalDate {
  const first = iso(year, month, 1);
  return addDays(first, ((day - weekday(first) + 7) % 7) + (n - 1) * 7);
}

/** The last Monday (1) of a month with 31 days. */
function lastMonday(year: number, month: number): LocalDate {
  const last = iso(year, month, 31);
  return addDays(last, -((weekday(last) - 1 + 7) % 7));
}

const HOLIDAYS: readonly { slug: string; name: string; on: (year: number) => LocalDate }[] = [
  { slug: "new-years-day", name: "New Year's Day", on: (y) => iso(y, 1, 1) },
  { slug: "mlk-day", name: "Martin Luther King Jr. Day", on: (y) => nth(y, 1, 1, 3) },
  { slug: "valentines-day", name: "Valentine's Day", on: (y) => iso(y, 2, 14) },
  { slug: "presidents-day", name: "Presidents' Day", on: (y) => nth(y, 2, 1, 3) },
  { slug: "mothers-day", name: "Mother's Day", on: (y) => nth(y, 5, 0, 2) },
  { slug: "memorial-day", name: "Memorial Day", on: (y) => lastMonday(y, 5) },
  { slug: "fathers-day", name: "Father's Day", on: (y) => nth(y, 6, 0, 3) },
  { slug: "independence-day", name: "Independence Day", on: (y) => iso(y, 7, 4) },
  { slug: "labor-day", name: "Labor Day", on: (y) => nth(y, 9, 1, 1) },
  { slug: "thanksgiving", name: "Thanksgiving", on: (y) => nth(y, 11, 4, 4) },
  { slug: "christmas", name: "Christmas Day", on: (y) => iso(y, 12, 25) },
  { slug: "new-years-eve", name: "New Year's Eve", on: (y) => iso(y, 12, 31) },
];

/** Add next year's once the organizer has published them. */
const EVENTS: readonly KeyDate[] = [
  {
    // miamiboatshow.com, read 2026-12-24
    key: "miami-boat-show-2027",
    name: "Miami Boat Show",
    from: "2027-02-10",
    to: "2027-02-14",
  },
  {
    // formula1.com/en/racing/2027, read 2026-12-24
    key: "miami-grand-prix-2027",
    name: "Miami Grand Prix",
    from: "2027-04-30",
    to: "2027-05-02",
  },
];

/** Every key date with a day from `from` to `to`, soonest first. */
export function keyDatesBetween(from: LocalDate, to: LocalDate): KeyDate[] {
  const years: number[] = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) years.push(y);
  const holidays = years.flatMap((y) =>
    HOLIDAYS.map((h) => ({ key: `${h.slug}-${y}`, name: h.name, from: h.on(y), to: h.on(y) }))
  );
  return [...holidays, ...EVENTS]
    .filter((d) => d.from <= to && d.to >= from)
    .sort((a, b) => (a.from === b.from ? a.name.localeCompare(b.name) : a.from < b.from ? -1 : 1));
}

/** How far ahead a brief can pick one. */
export const KEY_DATES_AHEAD = 90;

export const upcomingKeyDates = (today: LocalDate, days = KEY_DATES_AHEAD): KeyDate[] =>
  keyDatesBetween(today, addDays(today, days));

/** The key date a brief named, while it's still ahead. */
export const findKeyDate = (key: string, today: LocalDate): KeyDate | null =>
  upcomingKeyDates(today).find((d) => d.key === key) ?? null;

/** By day, for the calendar: an event on each of its days. */
export function keyDatesByDay(days: readonly LocalDate[]): Map<LocalDate, KeyDate[]> {
  const byDay = new Map<LocalDate, KeyDate[]>();
  if (days.length === 0) return byDay;
  const sorted = [...days].sort();
  for (const d of keyDatesBetween(sorted[0], sorted[sorted.length - 1])) {
    for (let i = 0; i <= diffDays(d.to, d.from); i++) {
      const day = addDays(d.from, i);
      byDay.set(day, [...(byDay.get(day) ?? []), d]);
    }
  }
  return byDay;
}
