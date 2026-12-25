import "server-only";

import { cache } from "react";
import { z } from "zod";
import { db } from "@/database/client";
import { periodParams, sourceShares } from "@/features/money/domain/financials";
import { bookingsBySource, sailTotals, sailTotalsBy } from "@/features/money/queries/finance.reads";
import {
  brokerCommissions,
  companyTotals,
  financialsScope,
  fleetLeaders,
  heldNow,
} from "@/features/money/queries/financials.reads";
import { figuresBehind } from "@/features/money/queries/trip-figures.reads";
import { monthDays, monthOf, monthsEndingWith, teamToday } from "@/shared/domain/local-time";
import { periodRange } from "@/shared/domain/period";
import { parseOrThrow } from "@/shared/lib/errors";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { regionIdSchema } from "@/shared/lib/validation/common";
import {
  dashboardTotals,
  fillSlots,
  fromTeamToday,
  paymentsSplit,
  periodTrips,
  seriesSlots,
  seriesWindow,
  sourceCounts,
  toTripSlots,
  tripsIn,
  tripsPerDay,
  upcomingCounts,
  type SeriesSlot,
} from "./domain/dashboard";
import type { MoneyView } from "./domain/dashboard-plan";
import { departureDays, nextDepartureLabel } from "./domain/today";
import { readHideMoney, writeHideMoney } from "./hide-money";
import { aheadTotals } from "./queries/dashboard.reads";
import { departures, departureWindow } from "./queries/today.reads";
import type {
  BrokersVM,
  CashVM,
  DashboardPeriodVM,
  OwnerPayoutsVM,
  PerformanceVM,
  SourcesVM,
  TripsVM,
  UpcomingVM,
} from "./dashboard.types";

/**
 * The admin dashboard's doors (PORTALS 9.1, BUSINESS-RULES 13). The period
 * blocks take the same ?period and ?region as Money > Financials and read
 * the same shared pieces (money/queries/financials.reads.ts), so the two
 * pages never disagree. Each door reads once per request: a page's blocks
 * share one read of the period and regions.
 * - Every door needs every trip (trip:view-all).
 * - The money doors (Performance, Cash position, Owner payouts, Broker
 *   commissions) also need the company's economics (trip:view-all +
 *   trip:view-economics), and Owner payouts payout:view, Broker commissions
 *   commission:view-all. They never read the Hide money cookie: it is a
 *   display preference, and the page doesn't mount them while it's on.
 * - The mixed doors (Upcoming trips, Where bookings come from, Trips) ask
 *   getMoneyView themselves and give a viewer without money, or with money
 *   hidden, shapes with no amount in them.
 */

const ECONOMICS = { trip: ["view-all", "view-economics"] } as const;
const EVERY_TRIP = { trip: ["view-all"] } as const;

/**
 * What the viewer may see on the Dashboard, read once per request: every
 * trip is needed to be here at all; the economics show the Hide money switch
 * and, unless this browser has it on, the money. Payout and commission views
 * pick their own blocks. For a viewer without the economics the cookie is
 * never read.
 */
export const getMoneyView = cache(async (): Promise<MoneyView> => {
  const me = await assertCan(EVERY_TRIP);
  const allowed = can(me, ECONOMICS);
  const hidden = allowed && (await readHideMoney());
  return {
    allowed,
    hidden,
    shown: allowed && !hidden,
    payouts: can(me, { payout: ["view"] }),
    commissions: can(me, { commission: ["view-all"] }),
  };
});

const hideMoneyInput = z.object({ hide: z.boolean() });

/**
 * The Hide money switch (raw: `{ hide }`): on this browser only, for the
 * Dashboard only. Only someone who sees the money can hide it.
 */
export async function setHideMoney(raw: unknown): Promise<{ hide: boolean }> {
  await assertCan(ECONOMICS);
  const { hide } = parseOrThrow(hideMoneyInput, raw);
  await writeHideMoney(hide);
  return { hide };
}

type Raw = { period?: unknown; region?: unknown };

/** The period and regions a link picked, read once per request for every block. */
const scopeOf = cache((period: string | null, region: string | null) =>
  financialsScope(db, { period, region }, new Date())
);

/**
 * The period and region a link picked, and the regions to pick from: the
 * page's header row. No money in it, so every trip is enough.
 */
export async function getDashboardPeriod(raw: Raw): Promise<DashboardPeriodVM> {
  await assertCan(EVERY_TRIP);
  const { period, region } = periodParams(raw);
  const s = await scopeOf(period, region);
  return { period: s.pick, regionId: s.regionId, regions: s.regionChoices };
}

/**
 * GMV, Expenses, Revenue and trips for the trips sailing in the period, the
 * chart around it, what their guests have paid and still owe (split by trips
 * still to sail and trips that sailed), and the company's take (company:view,
 * so super admins and Finance; every region).
 */
export async function getDashboardPerformance(raw: Raw): Promise<PerformanceVM> {
  const { period, region } = periodParams(raw);
  return performance(period, region);
}

const performance = cache(
  async (period: string | null, region: string | null): Promise<PerformanceVM> => {
    const me = await assertCan(ECONOMICS);
    const now = new Date();
    const today = teamToday(now);
    const s = await scopeOf(period, region);
    const chart = seriesWindow(s.pick);
    const [totals, slots, ahead, behind] = await Promise.all([
      sailTotals(db, s.scope),
      sailTotalsBy(db, { ...chart.range, regionId: s.scope.regionId }, chart.grain),
      aheadTotals(db, s.scope, today),
      figuresBehind(db),
    ]);
    return {
      period: s.pick,
      regionId: s.regionId,
      regions: s.regionChoices,
      behind,
      totals: dashboardTotals(totals),
      series: seriesSlots(s.pick, slots, monthOf(today)),
      payments: paymentsSplit(totals, ahead),
      companyTakeCents:
        can(me, { company: ["view"] }) && !s.regionId
          ? (await companyTotals(db, s.range, totals.kosNetCents, monthOf(today))).figures.takeCents
          : null,
    };
  }
);

/**
 * Trips booked in the period (trip.booked_at, as Financials counts them), by
 * source. With money shown, with GMV as Financials lists it; otherwise
 * counted only, the gross zeroed before ranking (sourceCounts).
 */
export async function getDashboardSources(raw: Raw): Promise<SourcesVM> {
  const { period, region } = periodParams(raw);
  return sources(period, region);
}

const sources = cache(async (period: string | null, region: string | null): Promise<SourcesVM> => {
  const { shown } = await getMoneyView();
  const s = await scopeOf(period, region);
  const rows = await bookingsBySource(db, s.instants);
  const scoped = { period: s.pick, regionId: s.regionId };
  return shown
    ? { ...scoped, money: true, sources: sourceShares(rows) }
    : { ...scoped, money: false, sources: sourceCounts(rows) };
});

/**
 * The money-free Trips chart: the trips sailing in each bar of the period's
 * chart (the same reads as Performance, so the two never disagree), the
 * period's total, and how many trips are still being worked out. No amount.
 */
export async function getDashboardTrips(raw: Raw): Promise<TripsVM> {
  const { period, region } = periodParams(raw);
  return tripsChart(period, region);
}

const tripsChart = cache(async (period: string | null, region: string | null): Promise<TripsVM> => {
  await assertCan(EVERY_TRIP);
  const s = await scopeOf(period, region);
  const chart = seriesWindow(s.pick);
  const [slots, behind] = await Promise.all([
    sailTotalsBy(db, { ...chart.range, regionId: s.scope.regionId }, chart.grain),
    figuresBehind(db),
  ]);
  const series = toTripSlots(seriesSlots(s.pick, slots, monthOf(teamToday(new Date()))));
  return { period: s.pick, regionId: s.regionId, total: periodTrips(series), series, behind };
});

/**
 * Commission by broker: earned on the trips sailing in the period, paid in
 * it, as Financials lists it. Every broker's commission (commission:view-all).
 */
export async function getDashboardBrokers(raw: Raw): Promise<BrokersVM> {
  const { period, region } = periodParams(raw);
  return brokers(period, region);
}

const brokers = cache(async (period: string | null, region: string | null): Promise<BrokersVM> => {
  await assertCan({ ...ECONOMICS, commission: ["view-all"] });
  const s = await scopeOf(period, region);
  return { period: s.pick, regionId: s.regionId, rows: await brokerCommissions(db, s, new Date()) };
});

const upcomingInput = z
  .object({ days: z.number().int().min(1).max(60).optional() })
  .nullish()
  .transform((v) => v?.days ?? 30);

/**
 * Booked boats leaving over the next `days` days (30 by default, 60 at most),
 * by day with their readiness, the trips on each day of the span, and the
 * tabs' numbers. Every region; needs every trip (trip:view-all). The money
 * chips name the balance only when the viewer sees the money (getMoneyView,
 * decided here, never by the caller); otherwise they say Balance due or
 * Balance overdue. The KOS Agent reads it too: its route never gets the
 * Dashboard's cookie, so it keeps the amounts its money-only users see.
 */
export async function getUpcomingTrips(raw?: unknown): Promise<UpcomingVM> {
  return upcoming(parseOrThrow(upcomingInput, raw));
}

const upcoming = cache(async (span: number): Promise<UpcomingVM> => {
  const { shown } = await getMoneyView();
  const now = new Date();
  const { from, to } = departureWindow(now, span);
  const rows = await departures(db, from, to, now);
  const today = teamToday(now);
  // From the team's today: a zone still on its yesterday dates none before it (PORTALS 9.1).
  const days = fromTeamToday(departureDays(rows, now, span, { amounts: shown }), today);
  return {
    span,
    trips: tripsIn(days),
    counts: upcomingCounts(days, today),
    days,
    today,
    perDay: tripsPerDay(days, today, span),
    nextDeparture: nextDepartureLabel(rows, now),
  };
});

/** Guest money as it stands now, read once per request for Cash position and Owner payouts. */
const heldNowOnce = cache(() => heldNow(db, new Date()));

/** Luke's ledger as it stands now, every region's: held, sent to owners, on hand, what guests owe, owners owed. */
export const getCashPosition = cache(async (): Promise<CashVM> => {
  await assertCan(ECONOMICS);
  return heldNowOnce();
});

/**
 * The owners owed as it stands now, every region's, most owed now first:
 * Owner payouts' own door, so a viewer without payout:view loses only this
 * block.
 */
export const getOwnerPayouts = cache(async (): Promise<OwnerPayoutsVM> => {
  await assertCan({ ...ECONOMICS, payout: ["view"] });
  return { owners: (await heldNowOnce()).owners };
});

const trailingInput = z
  .object({
    months: z.number().int().min(1).max(36).optional(),
    regionId: regionIdSchema.nullish(),
  })
  .nullish()
  .transform((v) => ({ months: v?.months ?? 12, regionId: v?.regionId ?? undefined }));

/**
 * The dashboard chart's figures for the `months` sail months up to the
 * team's current one (12 by default), oldest first, every region together or
 * one (raw: `{ months?, regionId? }`).
 */
export async function getTrailingMonths(raw: unknown): Promise<SeriesSlot[]> {
  await assertCan(ECONOMICS);
  const { months, regionId } = parseOrThrow(trailingInput, raw);
  const thisMonth = monthOf(teamToday(new Date()));
  const keys = monthsEndingWith(thisMonth, months);
  const scope = { from: monthDays(keys[0]).first, before: monthDays(thisMonth).next, regionId };
  return fillSlots(keys, await sailTotalsBy(db, scope, "month"), thisMonth);
}

const limitInput = z
  .object({ limit: z.number().int().min(1).max(50).optional() })
  .nullish()
  .transform((v) => v?.limit ?? 5);

/** This sail month's boats by what KOS keeps from them (raw: `{ limit? }`, 5 by default). */
export async function getFleetLeaders(
  raw?: unknown
): Promise<{ boatId: string; boatName: string; trips: number; kosKeepsCents: number }[]> {
  await assertCan(ECONOMICS);
  const limit = parseOrThrow(limitInput, raw);
  const month = monthOf(teamToday(new Date()));
  return (await fleetLeaders(db, periodRange({ kind: "month", month }))).slice(0, limit);
}
