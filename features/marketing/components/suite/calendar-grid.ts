import { formatInTimeZone } from "date-fns-tz";
import { calendarDays } from "@/features/marketing/domain/calendar";
import type { CalendarOffer, MarketingCalendar } from "@/features/marketing/marketing.types";
import { addDays, middayUtc, monthDays, monthOf, type LocalDate } from "@/shared/domain/local-time";
import { localDayWords } from "@/shared/domain/when-words";
import { itemLabel, itemsOn, type CalendarItem } from "./calendar-items";

/** The marketing calendar's month grid: its weeks, and what each day has. Pure. */

/** The day an offer starts, or its last. */
export interface OfferMark {
  offer: CalendarOffer;
  what: "starts" | "ends" | "1 day only";
}

/** "HOLIDAY starts" */
export const markWords = ({ offer, what }: OfferMark): string => `${offer.code} ${what}`;

export interface CalendarDay {
  day: LocalDate;
  /** Not one of the days around the month that fill its first and last week. */
  inMonth: boolean;
  items: CalendarItem[];
  marks: OfferMark[];
}

/** The offers that start or end on a day. The days between them have nothing. */
function marksOn(offers: readonly CalendarOffer[], day: LocalDate): OfferMark[] {
  return offers.flatMap((offer): OfferMark[] => {
    const starts = offer.from === day;
    const ends = offer.to === day;
    if (starts) return [{ offer, what: ends ? "1 day only" : "starts" }];
    return ends ? [{ offer, what: "ends" }] : [];
  });
}

/** The month's weeks, Sunday first. */
export function monthWeeks(calendar: MarketingCalendar): CalendarDay[][] {
  const { month, offers } = calendar;
  const days = calendarDays(month).map((day) => ({
    day,
    inMonth: monthOf(day) === month,
    items: itemsOn(calendar, day),
    marks: marksOn(offers, day),
  }));
  return Array.from({ length: days.length / 7 }, (_, week) => days.slice(week * 7, week * 7 + 7));
}

const covers = (o: CalendarOffer, first: LocalDate, last: LocalDate) =>
  o.from <= last && (o.to === null || o.to >= first);

/** The offers whose code works on a day. */
export function offersOn(calendar: MarketingCalendar, day: LocalDate): CalendarOffer[] {
  return calendar.offers.filter((o) => covers(o, day, day));
}

/** The offers that run in the month itself, not only in the days around it. */
export function offersInMonth({ month, offers }: MarketingCalendar): CalendarOffer[] {
  const { first, next } = monthDays(month);
  return offers.filter((o) => covers(o, first, addDays(next, -1)));
}

/** A day and all that's on it, for a screen reader. */
export function dayLabel(
  { day, items, marks }: CalendarDay,
  { now, today }: { now: Date; today: LocalDate }
): string {
  const parts = [...items.map((item) => itemLabel(item, today)), ...marks.map(markWords)];
  return `${localDayWords(day, now)}: ${parts.length > 0 ? parts.join("; ") : "nothing scheduled"}`;
}

/** "Wednesday, December 23", with the year only when it isn't this one: a day's own title. */
export function fullDayWords(day: LocalDate, today: LocalDate): string {
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return formatInTimeZone(middayUtc(day), "UTC", sameYear ? "EEEE, MMMM d" : "EEEE, MMMM d, yyyy");
}
