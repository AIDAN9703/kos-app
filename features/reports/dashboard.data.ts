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
import { REGION_IDS } from "@/shared/domain/values";
import { parseOrThrow } from "@/shared/lib/errors";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import {
  dashboardTotals,
  fillSlots,
  paymentsSplit,
  seriesSlots,
  seriesWindow,
  tripsIn,
  tripsPerDay,
  type SeriesSlot,
} from "./domain/dashboard";
import { departureDays, nextDepartureLabel } from "./domain/today";
import { aheadTotals } from "./queries/dashboard.reads";
import { departures, departureWindow } from "./queries/today.reads";
import type {
  BrokersVM,
  CashVM,
  DashboardPeriodVM,
  PerformanceVM,
  SourcesVM,
  UpcomingVM,
} from "./dashboard.types";

/**
 * The admin dashboard's doors (PORTALS 9.1). The period blocks take the same
 * ?period and ?region as Money > Financials and read the same shared pieces
 * (money/queries/financials.reads.ts), so the two pages never disagree.
 * Company figures need every trip and the company's economics
 * (trip:view-all + trip:view-economics); Upcoming trips needs every trip.
 * Each door reads once per request: a page's blocks share one read of the
 * period and regions.
 */

const ECONOMICS = { trip: ["view-all", "view-economics"] } as const;

type Raw = { period?: unknown; region?: unknown };

/** The period and regions a link picked, read once per request for every block. */
const scopeOf = cache((period: string | null, region: string | null) =>
  financialsScope(db, { period, region }, new Date())
);

/** The period and region a link picked, and the regions to pick from: the page's header row. */
export async function getDashboardPeriod(raw: Raw): Promise<DashboardPeriodVM> {
  await assertCan(ECONOMICS);
  const { period, region } = periodParams(raw);
  const s = await scopeOf(period, region);
  return { period: s.pick, regionId: s.regionId, regions: s.regionChoices };
}

/**
 * GMV, Expenses, Revenue and trips for the trips sailing in the period, the
 * chart around it, what their guests have paid and still owe (split by trips
 * still to sail and trips that sailed), and the company's take (a super
 * admin's: company:view, every region).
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

/** Trips booked in the period (trip.booked_at, as Financials counts them), by source. */
export async function getDashboardSources(raw: Raw): Promise<SourcesVM> {
  const { period, region } = periodParams(raw);
  return sources(period, region);
}

const sources = cache(async (period: string | null, region: string | null): Promise<SourcesVM> => {
  await assertCan(ECONOMICS);
  const s = await scopeOf(period, region);
  return {
    period: s.pick,
    regionId: s.regionId,
    sources: sourceShares(await bookingsBySource(db, s.instants)),
  };
});

/** Commission by broker: earned on the trips sailing in the period, paid in it, as Financials lists it. */
export async function getDashboardBrokers(raw: Raw): Promise<BrokersVM> {
  const { period, region } = periodParams(raw);
  return brokers(period, region);
}

const brokers = cache(async (period: string | null, region: string | null): Promise<BrokersVM> => {
  await assertCan(ECONOMICS);
  const s = await scopeOf(period, region);
  return { period: s.pick, regionId: s.regionId, rows: await brokerCommissions(db, s, new Date()) };
});

const upcomingInput = z
  .object({ days: z.number().int().min(1).max(60).optional() })
  .nullish()
  .transform((v) => v?.days ?? 30);

/**
 * Booked boats leaving over the next `days` days (30 by default, 60 at most),
 * by day with their readiness, and the trips on each day of the span. Every
 * region; needs every trip (trip:view-all).
 */
export async function getUpcomingTrips(raw?: unknown): Promise<UpcomingVM> {
  return upcoming(parseOrThrow(upcomingInput, raw));
}

const upcoming = cache(async (span: number): Promise<UpcomingVM> => {
  await assertCan({ trip: ["view-all"] });
  const now = new Date();
  const { from, to } = departureWindow(now, span);
  const rows = await departures(db, from, to, now);
  const days = departureDays(rows, now, span);
  const today = teamToday(now);
  return {
    span,
    trips: tripsIn(days),
    days,
    today,
    perDay: tripsPerDay(days, today, span),
    nextDeparture: nextDepartureLabel(rows, now),
  };
});

/** Luke's ledger as it stands now, every region's: held, sent to owners, on hand, what guests owe, owners owed. */
export const getCashPosition = cache(async (): Promise<CashVM> => {
  await assertCan(ECONOMICS);
  return heldNow(db, new Date());
});

const trailingInput = z
  .object({
    months: z.number().int().min(1).max(36).optional(),
    regionId: z.enum(REGION_IDS).nullish(),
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
