import { formatInTimeZone } from "date-fns-tz";
import { calendarDays } from "@/features/marketing/domain/calendar";
import type {
  CalendarCampaign,
  CalendarOffer,
  MarketingCalendar,
} from "@/features/marketing/marketing.types";
import { middayUtc, monthOf, type LocalDate } from "@/shared/domain/local-time";
import { localDayWords } from "@/shared/domain/when-words";

/** The campaign calendar's month grid: its weeks, and the offers as strips across them. Pure. */

/** An offer's strip in one week. Columns are 0 to 6, Sunday first. */
export interface OfferStrip {
  offer: CalendarOffer;
  /** On now or coming up; not one that ended or was used up. */
  live: boolean;
  /** Which line of the week's strips it's on. */
  lane: number;
  column: number;
  span: number;
  /** Its first or last day is in this week, so that end is round. */
  starts: boolean;
  ends: boolean;
}

export interface CalendarDay {
  day: LocalDate;
  /** Not one of the days around the month that fill its first and last week. */
  inMonth: boolean;
  campaigns: CalendarCampaign[];
  /** Offers there's no line for: counted once, on the day their strip would have begun. */
  offersLeftOut: number;
}

export interface CalendarWeek {
  days: CalendarDay[];
  strips: OfferStrip[];
  /** How many lines its strips take. */
  lanes: number;
}

/** More lines than this and a week is all offers. */
const MAX_LANES = 3;

const covers = (o: CalendarOffer, day: LocalDate) =>
  o.from <= day && (o.to === null || o.to >= day);
const over = (s: OfferStrip, column: number) => s.column <= column && column < s.column + s.span;

/** One week's strips, packed onto lines. */
function packed(days: LocalDate[], offers: readonly CalendarOffer[]): OfferStrip[] {
  const strips: OfferStrip[] = [];
  for (const offer of offers) {
    const on = days.flatMap((day, column) => (covers(offer, day) ? [column] : []));
    if (on.length === 0) continue;
    const taken = new Set(
      strips.filter((s) => on.some((column) => over(s, column))).map((s) => s.lane)
    );
    let lane = 0;
    while (taken.has(lane)) lane += 1;
    strips.push({
      offer,
      live: offer.status === "LIVE" || offer.status === "COMING_UP",
      lane,
      column: on[0],
      span: on.length,
      starts: days[on[0]] === offer.from,
      ends: days[on[on.length - 1]] === offer.to,
    });
  }
  return strips;
}

/**
 * The month's weeks. An offer has a strip in the week it starts (or the first week shown) and the
 * week it ends; the weeks between stay clear, and a day's dialog has every offer that works then.
 * With more offers than lines, the ones that start or end in the month keep theirs: they're the
 * news. The strips are in the order the offers start.
 */
export function monthWeeks(calendar: MarketingCalendar): CalendarWeek[] {
  const { month, offers } = calendar;
  const news = (o: CalendarOffer) =>
    monthOf(o.from) === month || (o.to !== null && monthOf(o.to) === month);
  const newsFirst = [...offers.filter(news), ...offers.filter((o) => !news(o))];
  const all = calendarDays(month);
  const seen = new Set<string>();
  return Array.from({ length: all.length / 7 }, (_, week) => {
    const days = all.slice(week * 7, week * 7 + 7);
    const drawn = (o: CalendarOffer) =>
      week === 0 || days.includes(o.from) || (o.to !== null && days.includes(o.to));
    const leftOut = packed(days, newsFirst.filter(drawn)).filter((s) => s.lane >= MAX_LANES);
    const strips = packed(
      days,
      offers.filter((o) => drawn(o) && !leftOut.some((s) => s.offer.id === o.id))
    );
    const uncounted = leftOut.filter((s) => !seen.has(s.offer.id));
    for (const s of [...strips, ...uncounted]) seen.add(s.offer.id);
    return {
      days: days.map((day, column) => ({
        day,
        inMonth: monthOf(day) === month,
        campaigns: calendar.campaigns.filter((c) => c.day === day),
        offersLeftOut: uncounted.filter((s) => s.column === column).length,
      })),
      strips,
      lanes: Math.max(0, ...strips.map((s) => s.lane + 1)),
    };
  });
}

/** What's on one day: its campaigns, and the offers whose code works then. */
export function onDay(
  calendar: MarketingCalendar,
  day: LocalDate
): { campaigns: CalendarCampaign[]; offers: CalendarOffer[] } {
  return {
    campaigns: calendar.campaigns.filter((c) => c.day === day),
    offers: calendar.offers.filter((o) => covers(o, day)),
  };
}

/** A day and all that's on it, for a screen reader: the cell itself has only blocks and strips. */
export function dayLabel(calendar: MarketingCalendar, day: LocalDate, now: Date): string {
  const { campaigns, offers } = onDay(calendar, day);
  const parts = [
    ...campaigns.map((c) => `${c.label}, ${c.status.toLowerCase()}`),
    ...offers.map((o) => `offer ${o.code}`),
  ];
  return `${localDayWords(day, now)}: ${parts.length > 0 ? parts.join("; ") : "nothing scheduled"}`;
}

/** "Wednesday, December 23", with the year only when it isn't this one: a day's own title. */
export function fullDayWords(day: LocalDate, today: LocalDate): string {
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return formatInTimeZone(middayUtc(day), "UTC", sameYear ? "EEEE, MMMM d" : "EEEE, MMMM d, yyyy");
}
