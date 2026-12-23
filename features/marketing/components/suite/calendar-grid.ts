import type {
  CalendarCampaign,
  CalendarOffer,
  MarketingCalendar,
} from "@/features/marketing/marketing.types";
import {
  addDays,
  diffDays,
  middayUtc,
  monthDays,
  monthOf,
  type LocalDate,
} from "@/shared/domain/local-time";
import { localDayWords } from "@/shared/domain/when-words";

/** The campaign calendar's month grid: its weeks, and the offers as bars across them. Pure. */

/** An offer's bar in one week. Columns are 0 to 6, Sunday first. */
export interface OfferBar {
  id: string;
  code: string;
  live: boolean;
  /** Which line of bars it's on, the same in every week. */
  lane: number;
  column: number;
  span: number;
  /** Its first or last day is in this week, so that end is round. */
  starts: boolean;
  ends: boolean;
}

export interface CalendarWeek {
  /** Seven, null before the 1st and after the last day. */
  days: (LocalDate | null)[];
  bars: OfferBar[];
}

export interface MonthGrid {
  weeks: CalendarWeek[];
  /** Lines of bars to leave room for, in every week alike. */
  lanes: number;
  /** Offers with no line of their own: the picked day still lists them. */
  offersLeftOut: number;
}

/** More bars than this and a week is all offers. */
const MAX_LANES = 3;

const covers = (o: CalendarOffer, day: LocalDate) =>
  o.from <= day && (o.to === null || o.to >= day);
const overlap = (a: CalendarOffer, b: CalendarOffer) =>
  (b.to === null || a.from <= b.to) && (a.to === null || b.from <= a.to);

/** Offers packed onto lines. Ones that start or end this month come first: they're the news. */
function lanesOf({ month, offers }: MarketingCalendar): CalendarOffer[][] {
  const news = (o: CalendarOffer) =>
    monthOf(o.from) === month || (o.to !== null && monthOf(o.to) === month);
  const lanes: CalendarOffer[][] = [];
  for (const offer of [...offers.filter(news), ...offers.filter((o) => !news(o))]) {
    const free = lanes.find((lane) => !lane.some((other) => overlap(offer, other)));
    if (free) free.push(offer);
    else lanes.push([offer]);
  }
  return lanes;
}

export function monthGrid(calendar: MarketingCalendar): MonthGrid {
  const { first, next } = monthDays(calendar.month);
  const before = middayUtc(first).getUTCDay();
  const length = diffDays(next, first);
  const lanes = lanesOf(calendar);
  const shown = lanes.slice(0, MAX_LANES);
  const weeks = Array.from({ length: Math.ceil((before + length) / 7) }, (_, week) => {
    const days = Array.from({ length: 7 }, (_, column) => {
      const day = addDays(first, week * 7 + column - before);
      return monthOf(day) === calendar.month ? day : null;
    });
    const bars = shown.flatMap((offers, lane) =>
      offers.flatMap((o): OfferBar[] => {
        const on = days.flatMap((day, column) => (day !== null && covers(o, day) ? [column] : []));
        if (on.length === 0) return [];
        const [column, last] = [on[0], on[on.length - 1]];
        return [
          {
            id: o.id,
            code: o.code,
            live: o.live,
            lane,
            column,
            span: on.length,
            starts: days[column] === o.from,
            ends: days[last] === o.to,
          },
        ];
      })
    );
    return { days, bars };
  });
  return { weeks, lanes: shown.length, offersLeftOut: lanes.slice(MAX_LANES).flat().length };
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

/** A day and all that's on it, for a screen reader: the cell itself has only chips and bars. */
export function dayLabel(calendar: MarketingCalendar, day: LocalDate, now: Date): string {
  const { campaigns, offers } = onDay(calendar, day);
  const parts = [
    ...campaigns.map((c) => `${c.label}, ${c.status.toLowerCase()}`),
    ...offers.map((o) => `offer ${o.code}`),
  ];
  return `${localDayWords(day, now)}: ${parts.length > 0 ? parts.join("; ") : "nothing on"}`;
}
