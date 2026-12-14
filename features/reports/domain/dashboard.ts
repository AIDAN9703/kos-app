import { expensesCents, slotKeys, slotTotals } from "@/features/money/domain/financials";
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
import { monthName, shortDayWords } from "@/shared/domain/when-words";
import type { DepartureDay } from "./today";

/**
 * The dashboard (PORTALS 9.1), folded from the finance reads: the period's
 * totals, the chart's slots, the guests' payments and the trips per day
 * ahead. Expenses, the slots' sums and bookings by source are Financials'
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

/** A bar of the chart: a month or a year. */
export interface SeriesSlot {
  /** The period link it opens: "2026-11" or "2026". */
  key: string;
  /** "November 2026" or "2026". */
  label: string;
  /** The axis's word: "Nov" or "2026". */
  shortLabel: string;
  gmvCents: number;
  expensesCents: number;
  revenueCents: number;
  trips: number;
  /** In the picked period (the picked month; every bar of a year or all time). */
  inPeriod: boolean;
  /** After the team's current month: booked ahead. */
  ahead: boolean;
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
 * The `count` days from `today` (the team's), each with the trips leaving
 * on it, zeros included. Each departure is dated in its own zone, so a day
 * just outside them (Athens already on the team's tomorrow, Chicago still
 * on its yesterday) widens the strip by that day, and every listed day has
 * a column.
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
