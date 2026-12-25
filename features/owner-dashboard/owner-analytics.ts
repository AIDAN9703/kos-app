import { addDays } from "date-fns";
import { autoPayoutDate } from "@/features/owner-accounts/owner-accounts.constants";
import {
  localMonth,
  monthsEndingWith,
  shiftMonth,
  TEAM_TIMEZONE,
  teamToday,
} from "@/shared/domain/local-time";
import { monthWords } from "@/shared/domain/when-words";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import { sumCents } from "@/shared/money";
import type {
  BoatPerformance,
  MonthlyPoint,
  OwnerAnalytics,
  OwnerBoat,
  OwnerCharter,
  OwnerKpis,
  StatementMonth,
} from "./owner.types";

/**
 * Pure analytics for the owner dashboard, derived from the owner's charters.
 * Dates bucket in each BOAT's own timezone, so a 9pm Miami charter never
 * lands on the next day because the server runs in UTC. "This year" and "this
 * month" turn over with the boat's clock for one boat's figures, and with the
 * team's for figures that add up every boat.
 */

/**
 * Charters that count toward earnings and activity: booked and completed
 * ones, and a cancelled one whose owner keeps a share (rule 9.3). A request
 * isn't booked yet, so it never counts (PORTALS 9.10: no money until booked).
 */
function isEarning(c: OwnerCharter): boolean {
  if (c.status === "REQUEST") return false;
  return c.status !== "CANCELLED" || (c.payoutCents ?? 0) > 0;
}

/** Sailed or booked: what counts as time on the water. */
function isSailing(c: OwnerCharter): boolean {
  return c.status !== "CANCELLED";
}

function charterHours(c: Pick<OwnerCharter, "startsAt" | "endsAt">): number {
  return Math.max(0, Math.round((c.endsAt.getTime() - c.startsAt.getTime()) / 36e5));
}

/** "yyyy-MM-dd" for every boat-local day a charter touches (multi-day trips span several). */
export function charterDayKeys(
  c: Pick<OwnerCharter, "startsAt" | "endsAt" | "timezone">
): string[] {
  const first = formatBoatLocal(c.startsAt, c.timezone, "yyyy-MM-dd");
  // End is exclusive: a charter ending exactly at midnight doesn't claim the next day.
  const last = formatBoatLocal(new Date(c.endsAt.getTime() - 1), c.timezone, "yyyy-MM-dd");
  // Walk calendar dates at noon UTC so no offset can shift the day.
  const keys: string[] = [];
  for (let d = new Date(`${first}T12:00:00Z`); keys.length < 60; d = addDays(d, 1)) {
    const key = d.toISOString().slice(0, 10);
    keys.push(key);
    if (key >= last) break;
  }
  return keys;
}

function isUpcomingCharter(c: OwnerCharter, now: Date): boolean {
  return c.status === "BOOKED" && c.startsAt >= now;
}

/** Pay states whose money is still on its way to the owner (not on hold, not paid). */
const ON_ITS_WAY = new Set<OwnerCharter["payState"]>(["BOOKED", "TO_BE_PAID", "HELD", "SENDING"]);

/**
 * What one charter still owes the owner: booked ahead, or sailed and waiting
 * for its payout. Zero once paid, and while something holds it.
 */
export function stillToComeCents(
  c: Pick<OwnerCharter, "payState" | "payoutCents" | "paidOutCents">
): number {
  if (!ON_ITS_WAY.has(c.payState)) return 0;
  return Math.max(0, (c.payoutCents ?? 0) - c.paidOutCents);
}

/** "2026", on the team's clock: the year of every figure that adds up the owner's boats. */
const teamYear = (now: Date) => teamToday(now).slice(0, 4);

function buildKpis(charters: OwnerCharter[], now: Date): OwnerKpis {
  const year = teamYear(now);
  const earning = charters.filter(isEarning);
  const thisYear = earning.filter((c) => formatBoatLocal(c.startsAt, c.timezone, "yyyy") === year);
  const sailed = thisYear.filter(isSailing);
  return {
    year,
    paidThisYearCents: thisYear.reduce((s, c) => s + c.paidOutCents, 0),
    comingToYouCents: sumCents(earning.map(stillToComeCents)),
    chartersThisYear: sailed.length,
    hoursThisYear: sailed.reduce((s, c) => s + charterHours(c), 0),
  };
}

/**
 * Month buckets, oldest first: `back` months before this one, this month,
 * and `ahead` months after it (marked future: booked, not yet sailed).
 */
export function buildMonthly(
  charters: OwnerCharter[],
  now: Date,
  back = 11,
  ahead = 0
): MonthlyPoint[] {
  const last = shiftMonth(localMonth(now, TEAM_TIMEZONE), ahead);
  const months: MonthlyPoint[] = monthsEndingWith(last, back + 1 + ahead).map((key, i) => ({
    key,
    label: monthWords(key).slice(0, 3),
    longLabel: monthWords(key),
    earningsCents: 0,
    charters: 0,
    future: i > back,
  }));
  const byKey = new Map(months.map((m) => [m.key, m]));
  for (const c of charters.filter(isEarning)) {
    const point = byKey.get(formatBoatLocal(c.startsAt, c.timezone, "yyyy-MM"));
    if (!point) continue;
    if (isSailing(c)) point.charters += 1;
    point.earningsCents += c.payoutCents ?? 0;
  }
  return months;
}

function buildByBoat(charters: OwnerCharter[], boats: OwnerBoat[], now: Date): BoatPerformance[] {
  return boats.map((boat) => {
    const year = formatBoatLocal(now, boat.timezone, "yyyy");
    const mine = charters.filter((c) => c.boatId === boat.id);
    const sailed = mine.filter(
      (c) =>
        isEarning(c) && isSailing(c) && formatBoatLocal(c.startsAt, c.timezone, "yyyy") === year
    );
    return {
      boatId: boat.id,
      charters: sailed.length,
      hours: sailed.reduce((s, c) => s + charterHours(c), 0),
      nextCharter: mine.find((c) => isUpcomingCharter(c, now)) ?? null,
    };
  });
}

export function buildOwnerAnalytics(
  charters: OwnerCharter[],
  boats: OwnerBoat[],
  now: Date = new Date()
): OwnerAnalytics {
  return {
    kpis: buildKpis(charters, now),
    byBoat: buildByBoat(charters, boats, now),
  };
}

/** Requests / upcoming / past / cancelled split for the charters page, each in reading order. */
export function splitCharters(charters: OwnerCharter[], now: Date = new Date()) {
  return {
    requests: charters.filter((c) => c.status === "REQUEST" && c.startsAt >= now),
    upcoming: charters.filter((c) => isUpcomingCharter(c, now)),
    past: charters
      .filter(
        (c) => c.status !== "CANCELLED" && c.status !== "REQUEST" && !isUpcomingCharter(c, now)
      )
      .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime()),
    cancelled: charters
      .filter((c) => c.status === "CANCELLED")
      .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime()),
  };
}

/**
 * The Earnings statement: every charter that pays (or paid) the owner,
 * newest first, grouped by month on the boat's clock, with each month's
 * total owner pay.
 */
export function buildStatement(charters: OwnerCharter[]): StatementMonth[] {
  const rows = charters
    // A request isn't on the statement until it's booked.
    .filter((c) => c.status !== "REQUEST")
    .filter((c) => c.status !== "CANCELLED" || (c.payState !== null && c.payState !== "NONE"))
    .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime());
  const months = new Map<string, { label: string; rows: OwnerCharter[] }>();
  for (const c of rows) {
    const key = formatBoatLocal(c.startsAt, c.timezone, "yyyy-MM");
    const month = months.get(key) ?? {
      label: formatBoatLocal(c.startsAt, c.timezone, "MMMM yyyy"),
      rows: [],
    };
    month.rows.push(c);
    months.set(key, month);
  }
  return [...months].map(([key, m]) => ({
    key,
    label: m.label,
    totalCents: sumCents(m.rows.map((c) => c.payoutCents ?? 0)),
    rows: m.rows,
  }));
}

/** Booked charters starting in the next `days` days (the Overview hero's "Charters, next 90 days"). */
export function chartersWithin(charters: OwnerCharter[], now: Date, days: number): number {
  const end = addDays(now, days);
  return charters.filter((c) => isUpcomingCharter(c, now) && c.startsAt < end).length;
}

/** Pay states the daily run still has to pay out: the ones a payout date applies to. */
const STILL_TO_PAY = new Set<OwnerCharter["payState"]>(["BOOKED", "TO_BE_PAID", "HELD"]);

/**
 * The next payout (PORTALS 9.12): the earliest payout day among charters
 * still to be paid that a super admin has released (B37: before that there's
 * no day to promise), and what it pays in all. Days are on each boat's clock.
 */
export function nextPayout(
  charters: OwnerCharter[],
  now: Date
): { amountCents: number; on: Date; timezone: string } | null {
  const due = new Map<string, { on: Date; timezone: string; cents: number[] }>();
  for (const c of charters) {
    if (!STILL_TO_PAY.has(c.payState) || !c.released || c.payoutCents === null) continue;
    const left = c.payoutCents - c.paidOutCents;
    if (left <= 0) continue;
    const on = autoPayoutDate(c.endsAt, c.timezone, now);
    const key = formatBoatLocal(on, c.timezone, "yyyy-MM-dd");
    const day = due.get(key) ?? { on, timezone: c.timezone, cents: [] };
    day.cents.push(left);
    due.set(key, day);
  }
  const first = [...due.keys()].sort()[0];
  if (!first) return null;
  const day = due.get(first)!;
  return { amountCents: sumCents(day.cents), on: day.on, timezone: day.timezone };
}

/**
 * Beside the next payout on Earnings: what's still coming after it, sailed
 * or booked. Money already sending lands before the next payout, so it
 * isn't "after that".
 */
export function afterNextPayoutCents(
  charters: OwnerCharter[],
  next: { amountCents: number }
): number {
  const coming = sumCents(
    charters.filter((c) => isEarning(c) && c.payState !== "SENDING").map(stillToComeCents)
  );
  return Math.max(0, coming - next.amountCents);
}

/**
 * Earnings by boat (PORTALS 9.12): paid on this year's charters, and what's
 * still coming (sailed and waiting for its payout, or booked ahead), so a
 * charter between its trip and its payout counts somewhere.
 */
export function earningsByBoat(
  charters: OwnerCharter[],
  boats: Pick<OwnerBoat, "id" | "name" | "make" | "model">[],
  now: Date
): {
  boatId: string;
  boatName: string;
  model: string | null;
  paidThisYearCents: number;
  comingCents: number;
}[] {
  const year = teamYear(now);
  return boats
    .map((b) => {
      const mine = charters.filter((c) => c.boatId === b.id && isEarning(c));
      return {
        boatId: b.id,
        boatName: b.name,
        model: [b.make, b.model].filter(Boolean).join(" ") || null,
        paidThisYearCents: sumCents(
          mine
            .filter((c) => formatBoatLocal(c.startsAt, c.timezone, "yyyy") === year)
            .map((c) => c.paidOutCents)
        ),
        comingCents: sumCents(mine.map(stillToComeCents)),
      };
    })
    .filter((b) => b.paidThisYearCents > 0 || b.comingCents > 0)
    .sort((a, b) => b.paidThisYearCents + b.comingCents - (a.paidThisYearCents + a.comingCents));
}
