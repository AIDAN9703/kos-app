import {
  expensesCents,
  slotKeys,
  slotTotals,
  sourceShares,
} from "@/features/money/domain/financials";
import type { SailTotals } from "@/features/money/queries/finance.reads";
import {
  addDays,
  middayUtc,
  monthsEndingWith,
  shiftMonth,
  type LocalDate,
  type LocalMonth,
} from "@/shared/domain/local-time";
import {
  periodRange,
  periodWords,
  slotPeriod,
  type Period,
  type PeriodPick,
} from "@/shared/domain/period";
import type { BookingSource } from "@/shared/domain/values";
import { monthName, shortDayWords } from "@/shared/domain/when-words";
import type { DepartureDay, DepartureRow } from "./today";

/**
 * The dashboard (PORTALS 9.1), folded from the finance reads: the period's
 * totals, the chart's slots, the guests' payments, the trips per day ahead
 * with Upcoming's tabs and week bands, and the money-free shapes (trip
 * counts by slot, bookings by source without GMV). Expenses, the slots' sums and bookings by source are Financials'
 * own functions (money/domain/financials.ts), so the two pages agree. Every amount is a sum SQL took over
 * trip_figures; nothing here applies a money rule, it only lays the sums out
 * and takes differences. Pure and client-safe.
 */

// ── Totals ──────────────────────────────────────────────────────────────────

/** Luke's totals block. GMV is Expenses plus Revenue, exactly. */
export interface DashboardTotals {
  /** What guests pay: booked trips, plus what cancelled ones kept (Financials' "Guest pays"). */
  gmvCents: number;
  /** Everything of GMV that isn't KOS net: the parts below. */
  expensesCents: number;
  /** KOS net. */
  revenueCents: number;
  /** Booked trips; cancelled ones apart. */
  trips: number;
  cancelledTrips: number;
  taxCents: number;
  ownerPayCents: number;
  captainCostCents: number;
  addOnCostCents: number;
  tripCostCents: number;
  commissionCents: number;
  stripeFeesCents: number;
}

/** The period's totals, with what Expenses is made of. */
export function dashboardTotals(t: SailTotals): DashboardTotals {
  return {
    gmvCents: t.grossCents,
    expensesCents: expensesCents(t),
    revenueCents: t.kosNetCents,
    trips: t.trips,
    cancelledTrips: t.cancelledTrips,
    taxCents: t.taxCents,
    ownerPayCents: t.ownerPayCents,
    captainCostCents: t.captainCostCents,
    addOnCostCents: t.addOnCostCents,
    tripCostCents: t.tripCostCents,
    commissionCents: t.commissionCents,
    stripeFeesCents: t.stripeFeesCents,
  };
}

// ── The chart's slots ───────────────────────────────────────────────────────

type SeriesGrain = "month" | "year";

/** What every bar of a chart has, whatever it measures: a month or a year. */
export interface ChartSlot {
  /** The period link it opens: "2026-11" or "2026". */
  key: string;
  /** "November 2026" or "2026". */
  label: string;
  /** The axis's word: "Nov" or "2026". */
  shortLabel: string;
  /** In the picked period (the picked month; every bar of a year or all time). */
  inPeriod: boolean;
  /** After the team's current month: booked ahead. */
  ahead: boolean;
}

/** A bar of Performance's chart, with its four figures. */
export interface SeriesSlot extends ChartSlot {
  gmvCents: number;
  expensesCents: number;
  revenueCents: number;
  trips: number;
}

/** A bar of the money-free Trips chart: the trips sailing in it, and no amount. */
export interface TripSlot extends ChartSlot {
  trips: number;
}

/**
 * Performance's bars with their money taken off: the same slots, so the
 * Trips chart and Performance's Trips tab never disagree.
 */
export function toTripSlots(slots: readonly SeriesSlot[]): TripSlot[] {
  return slots.map((s) => ({
    key: s.key,
    label: s.label,
    shortLabel: s.shortLabel,
    trips: s.trips,
    inPeriod: s.inPeriod,
    ahead: s.ahead,
  }));
}

/** The period's trips: its bars added up (every bar of a year or all time; a month's one). */
export function periodTrips(slots: readonly Pick<TripSlot, "trips" | "inPeriod">[]): number {
  return slots.reduce((n, s) => (s.inPeriod ? n + s.trips : n), 0);
}

/** How many months a month's chart shows before it, and after it. */
const MONTHS_BEFORE = 9;
const MONTHS_AFTER = 2;

/**
 * What a pick's chart reads: a month's twelve months around it, a year's
 * twelve months, or all time by year.
 */
export function seriesWindow(pick: PeriodPick): { grain: SeriesGrain; range: Period } {
  switch (pick.kind) {
    case "month":
      return {
        grain: "month",
        range: {
          from: `${shiftMonth(pick.month, -MONTHS_BEFORE)}-01`,
          before: `${shiftMonth(pick.month, MONTHS_AFTER + 1)}-01`,
        },
      };
    case "year":
      return { grain: "month", range: periodRange(pick) };
    case "all":
      return { grain: "year", range: {} };
  }
}

/**
 * The chart's bars, oldest first, every slot present (zeros included).
 * `rows` are sailTotalsBy's over seriesWindow(pick); all time runs from the
 * first year with trips to the last.
 */
export function seriesSlots(
  pick: PeriodPick,
  rows: readonly (SailTotals & { key: string })[],
  thisMonth: LocalMonth
): SeriesSlot[] {
  if (pick.kind !== "month") return fillSlots(slotKeys(pick, rows), rows, thisMonth);
  return fillSlots(
    monthsEndingWith(shiftMonth(pick.month, MONTHS_AFTER), MONTHS_BEFORE + 1 + MONTHS_AFTER),
    rows,
    thisMonth,
    (key) => key === pick.month
  );
}

/**
 * A bar per key ("YYYY-MM" or "YYYY"), in the keys' order (slotTotals: a
 * key with no row is all zeros). Every bar is in the period unless
 * `inPeriod` says otherwise.
 */
export function fillSlots(
  keys: readonly string[],
  rows: readonly (SailTotals & { key: string })[],
  thisMonth: LocalMonth,
  inPeriod: (key: string) => boolean = () => true
): SeriesSlot[] {
  const thisYear = thisMonth.slice(0, 4);
  return slotTotals(keys, rows).map((t) => {
    const isMonth = t.key.length === 7;
    return {
      key: t.key,
      label: periodWords(slotPeriod(t.key)),
      shortLabel: isMonth ? monthName(t.key).slice(0, 3) : t.key,
      gmvCents: t.grossCents,
      expensesCents: t.expensesCents,
      revenueCents: t.kosNetCents,
      trips: t.trips,
      inPeriod: inPeriod(t.key),
      // "YYYY-MM" and "YYYY" both order as text.
      ahead: isMonth ? t.key > thisMonth : t.key > thisYear,
    };
  });
}

// ── Guests' payments (Luke's month block) ───────────────────────────────────

export interface PaymentsSplit {
  /** What the period's booked trips come to. */
  totalCents: number;
  /** What their guests have paid. */
  paidCents: number;
  /** What their guests still owe (an overpaid trip owes nothing, so this can be less than total − paid). */
  balanceCents: number;
  /** Of the balance, what trips sailing today or later owe. */
  aheadBalanceCents: number;
  /** Of the balance, what trips that already sailed owe. */
  sailedBalanceCents: number;
}

/**
 * The part of the period still to sail, from today on: null once the period
 * is over. All time is from today on.
 */
export function aheadPeriod(range: Period, today: LocalDate): Period | null {
  const from = range.from && range.from > today ? range.from : today;
  if (range.before && range.before <= from) return null;
  return { from, before: range.before };
}

/** The period's money from guests; `ahead` is sailTotals over aheadPeriod, null when there's none. */
export function paymentsSplit(
  period: Pick<SailTotals, "bookedCents" | "paidCents" | "balanceCents">,
  ahead: Pick<SailTotals, "balanceCents"> | null
): PaymentsSplit {
  const aheadBalanceCents = ahead?.balanceCents ?? 0;
  return {
    totalCents: period.bookedCents,
    paidCents: period.paidCents,
    balanceCents: period.balanceCents,
    aheadBalanceCents,
    sailedBalanceCents: period.balanceCents - aheadBalanceCents,
  };
}

// ── Upcoming trips ──────────────────────────────────────────────────────────

/** A day of the upcoming strip. */
export interface DayCount {
  date: LocalDate;
  /** "Sat, Nov 22". */
  label: string;
  weekend: boolean;
  /** Trips leaving that day (a trip with two boats counts once). */
  trips: number;
}

/**
 * The departure days from the team's today on: Upcoming runs from today, and
 * Today is always first (PORTALS 9.1). Each departure is dated in its own
 * zone (departureDays), so for an hour a night a zone still on its yesterday
 * (Chicago at half past midnight in New York) dates a trip before the team's
 * today; the Dashboard leaves that day out of its list, its strip and every
 * count.
 */
export function fromTeamToday(days: readonly DepartureDay[], today: LocalDate): DepartureDay[] {
  return days.filter((d) => d.date >= today);
}

/**
 * The `count` days from `today` (the team's), each with the trips leaving
 * on it, zeros included. Each departure is dated in its own zone, so a day
 * just outside them (Athens already on the team's tomorrow) widens the strip
 * by that day, and every listed day has a column. The Dashboard passes only
 * days from today (fromTeamToday).
 */
export function tripsPerDay(
  days: readonly DepartureDay[],
  today: LocalDate,
  count: number
): DayCount[] {
  const tripsOn = new Map(days.map((d) => [d.date, new Set(d.rows.map((r) => r.tripId)).size]));
  const dated = [today, addDays(today, count - 1), ...days.map((d) => d.date)].sort();
  const first = dated[0];
  const last = dated[dated.length - 1];
  const dates: LocalDate[] = [];
  for (let date = first; date <= last; date = addDays(date, 1)) dates.push(date);
  return dates.map((date) => {
    const noon = middayUtc(date);
    const weekday = noon.getUTCDay();
    return {
      date,
      label: shortDayWords(date),
      weekend: weekday === 0 || weekday === 6,
      trips: tripsOn.get(date) ?? 0,
    };
  });
}

/** Trips leaving across the days (a trip with two boats, or over two days, counts once). */
export function tripsIn(days: readonly DepartureDay[]): number {
  return new Set(days.flatMap((d) => d.rows.map((r) => r.tripId))).size;
}

// ── Upcoming's tabs ─────────────────────────────────────────────────────────

/** Upcoming trips' four tabs: the two windows, then Luke's open tasks and money follow-ups. */
export type UpcomingTab = "next30" | "next7" | "notReady" | "overdue";

export const UPCOMING_TABS: readonly { key: UpcomingTab; label: string }[] = [
  { key: "next30", label: "Next 30 days" },
  { key: "next7", label: "Next 7 days" },
  { key: "notReady", label: "Not ready" },
  { key: "overdue", label: "Balance overdue" },
];

/** How many days the strip shows on a tab: a week on Next 7 days, the 30 days on the rest. */
export function stripDays(tab: UpcomingTab): number {
  return tab === "next7" ? 7 : 30;
}

/**
 * Whether a boat leaving on `dayDate` is listed under `tab`. The upcoming
 * list holds the 30 days, so Next 30 days lists every row; Next 7 days the
 * team's today and the six days after; Not ready a row whose owner or captain chip is amber
 * (Waiting on owner, KOS fleet with no OK, No captain); Balance overdue a row
 * whose money chip is. Every amber chip is counted under one of the last two.
 */
export function inTab(
  row: Pick<DepartureRow, "chips">,
  tab: UpcomingTab,
  dayDate: LocalDate,
  today: LocalDate
): boolean {
  switch (tab) {
    case "next30":
      return true;
    case "next7":
      return dayDate >= today && dayDate <= addDays(today, 6);
    case "notReady":
      return row.chips.some((c) => (c.kind === "owner" || c.kind === "captain") && c.missing);
    case "overdue":
      return row.chips.some((c) => c.kind === "money" && c.missing);
  }
}

/** The days with only the rows `tab` lists; a day left with none is dropped. */
export function tabDays(
  days: readonly DepartureDay[],
  tab: UpcomingTab,
  today: LocalDate
): DepartureDay[] {
  return days.flatMap((d) => {
    const rows = d.rows.filter((r) => inTab(r, tab, d.date, today));
    return rows.length > 0 ? [{ ...d, rows }] : [];
  });
}

/**
 * The days from today, with Today first, so the list always has one: as
 * they are when something sails today, or with an empty Today ahead of them.
 * A day before the team's today isn't listed (fromTeamToday).
 */
export function withToday(days: readonly DepartureDay[], today: LocalDate): DepartureDay[] {
  const ahead = fromTeamToday(days, today);
  if (ahead.some((d) => d.date === today)) return ahead;
  return [{ date: today, label: shortDayWords(today), rows: [] }, ...ahead];
}

export type UpcomingCounts = Record<UpcomingTab, number>;

/** Each tab's number: the trips it lists, a trip with two boats (or over two days) counted once. */
export function upcomingCounts(days: readonly DepartureDay[], today: LocalDate): UpcomingCounts {
  return {
    next30: tripsIn(tabDays(days, "next30", today)),
    next7: tripsIn(tabDays(days, "next7", today)),
    notReady: tripsIn(tabDays(days, "notReady", today)),
    overdue: tripsIn(tabDays(days, "overdue", today)),
  };
}

// ── Week bands ──────────────────────────────────────────────────────────────

/**
 * The Tuesday a day's week starts on (Luke's weeks run Tuesday to Monday):
 * the day itself on a Tuesday. Calendar arithmetic, so DST never moves it.
 */
export function tuesdayOf(date: LocalDate): LocalDate {
  const back = (middayUtc(date).getUTCDay() - 2 + 7) % 7;
  return addDays(date, -back);
}

/** The muted line before a later week's first day: "Week of Tue, Dec 29" and its trips. */
export interface WeekBand {
  label: string;
  trips: number;
}

/**
 * The bands of a list of days, keyed by the day each sits before: one
 * before the first listed day of every Tuesday-to-Monday week after the
 * first one listed, with that week's trips (a trip with two boats counted
 * once). A day listed with no rows (Today, when nothing sails) counts as
 * listed, so its week is the first.
 */
export function weekBands(days: readonly DepartureDay[]): Map<LocalDate, WeekBand> {
  const bands = new Map<LocalDate, WeekBand>();
  const weeks = new Map<LocalDate, { first: LocalDate; trips: Set<string> }>();
  for (const day of days) {
    const week = tuesdayOf(day.date);
    const entry = weeks.get(week) ?? { first: day.date, trips: new Set<string>() };
    for (const r of day.rows) entry.trips.add(r.tripId);
    weeks.set(week, entry);
  }
  [...weeks.entries()].slice(1).forEach(([week, { first, trips }]) => {
    bands.set(first, { label: `Week of ${shortDayWords(week)}`, trips: trips.size });
  });
  return bands;
}

// ── Where bookings come from, without money ─────────────────────────────────

/** A source's part of the period's bookings, counted only. */
export interface SourceCount {
  source: BookingSource;
  count: number;
  /** count / total, 0 to 1. */
  share: number;
}

/** Bookings by source with no GMV: for a viewer without the economics, or with money hidden. */
export interface SourceCounts {
  total: number;
  /** The sources with bookings, most first, then the list's own order. */
  rows: SourceCount[];
}

/**
 * bookingsBySource's rows as counts and shares, with no money in them. Each
 * gross is zeroed BEFORE ranking: sourceShares breaks ties on gross, so
 * ranking first would let the order say which source took more.
 */
export function sourceCounts(
  rows: readonly { source: BookingSource; trips: number; grossCents: number }[]
): SourceCounts {
  const shares = sourceShares(
    rows.map((r) => ({ source: r.source, trips: r.trips, grossCents: 0 }))
  );
  return {
    total: shares.total,
    rows: shares.rows.map((r) => ({ source: r.source, count: r.count, share: r.share })),
  };
}
