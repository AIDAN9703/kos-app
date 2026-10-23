import "server-only";

import { addDays, eachMonthOfInterval, endOfMonth, format, startOfMonth, subMonths } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";

import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import type { BoatShowcaseData, ShowcaseItem, ShowcaseKind } from "@/features/boats/showcase/boat-showcase.types";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { listCalendar } from "@/features/trips/queries/trip-views.reads";
import type { CalendarItem } from "@/features/trips/board.types";
import { allInFromCents, type RateFact } from "@/shared/money";

/**
 * One boat's operating picture: what's next on its calendar, how full it has
 * been, and what it has booked. Reads only (trips, holds, blocks and imported
 * events from the trip calendar; money from the trip lines); the data layer
 * checks access.
 *
 * "Booked" is what the boat's own lines came to (charter, cleaning, add-ons,
 * other) on trips that are Reserved, Confirmed or Completed: before the
 * trip's discount, the service fee and tax.
 */

const DAY = 86_400_000;
const BOAT_LINE_KINDS = new Set(["CHARTER", "CLEANING", "ADD_ON", "OTHER"]);

const KIND: Record<CalendarItem["kind"], ShowcaseKind> = {
  TRIP: "booked",
  HOLD: "proposed",
  BLOCK: "block",
  IMPORTED: "external",
};

export async function getBoatShowcase(
  boat: { id: string; timezone: string; cleaningFeeCents: number | null; rates: readonly RateFact[] }
): Promise<BoatShowcaseData> {
  const tz = boat.timezone;
  const now = new Date();
  const monthsFrom = startOfMonth(subMonths(now, 11));
  // The dot grid: 13 weeks back to 5 weeks ahead, whole weeks (Mon–Sun).
  const today = new Date(`${formatInTimeZone(now, tz, "yyyy-MM-dd")}T12:00:00Z`);
  const weekday = (today.getUTCDay() + 6) % 7;
  const gridStart = addDays(today, -weekday - 7 * 13);
  const gridEnd = addDays(gridStart, 7 * 18);
  const from = new Date(Math.min(monthsFrom.getTime(), gridStart.getTime()));
  const to = new Date(Math.max(gridEnd.getTime(), now.getTime() + 45 * DAY));

  const items = await listCalendar(db, { from, to }, { boatIds: [boat.id] });
  const trips = items.filter((i) => i.kind === "TRIP");
  const money = await loadTripMoneyFacts(
    db,
    trips.flatMap((t) => (t.tripId ? [t.tripId] : []))
  );
  const bookedCents = (t: CalendarItem) =>
    (t.tripId ? (money.get(t.tripId)?.lines ?? []) : [])
      .filter((l) => l.tripBoatId === t.id && BOAT_LINE_KINDS.has(l.kind))
      .reduce((sum, l) => sum + l.amountCents, 0);

  // Next on the calendar: trips, holds, imported events and blocks, soonest first.
  const horizon = now.getTime() + 45 * DAY;
  const upcoming: ShowcaseItem[] = items
    .filter((i) => i.endsAt.getTime() > now.getTime() && i.startsAt.getTime() < horizon)
    .map((i) => ({
      id: i.id,
      kind: KIND[i.kind],
      label: i.label,
      start: i.startsAt,
      end: i.endsAt,
      href: i.tripId ? `/admin/trips/${i.tripId}` : null,
    }))
    .slice(0, 7);

  // Booked hours per boat-local day for the dot grid (a trip counts on the day
  // it starts); holds mark a day without filling it.
  const hoursByDay = new Map<string, number>();
  const heldDays = new Set<string>();
  for (const i of items) {
    if (i.kind !== "TRIP" && i.kind !== "HOLD") continue;
    const key = formatInTimeZone(i.startsAt, tz, "yyyy-MM-dd");
    if (i.kind === "HOLD") heldDays.add(key);
    else hoursByDay.set(key, Math.min(24, (hoursByDay.get(key) ?? 0) + (i.endsAt.getTime() - i.startsAt.getTime()) / 3_600_000));
  }
  const todayKey = formatInTimeZone(now, tz, "yyyy-MM-dd");
  const days = Array.from({ length: 7 * 18 }, (_, n) => {
    const key = format(addDays(gridStart, n), "yyyy-MM-dd");
    return { key, hours: Math.round((hoursByDay.get(key) ?? 0) * 10) / 10, proposed: heldDays.has(key), future: key > todayKey };
  });

  const monthOf = (d: Date) => formatInTimeZone(d, tz, "yyyy-MM");
  const months = eachMonthOfInterval({ start: monthsFrom, end: now }).map((m) => {
    const key = format(m, "yyyy-MM");
    const inMonth = trips.filter((t) => monthOf(t.startsAt) === key);
    return {
      key,
      label: format(m, "MMM"),
      bookedCents: inMonth.reduce((sum, t) => sum + bookedCents(t), 0),
      trips: inMonth.length,
      hours: Math.round(inMonth.reduce((sum, t) => sum + (t.endsAt.getTime() - t.startsAt.getTime()) / 3_600_000, 0)),
    };
  });

  const yearKey = formatInTimeZone(now, tz, "yyyy");
  const thisYear = months.filter((m) => m.key.startsWith(yearKey));
  const tripsYtd = thisYear.reduce((n, m) => n + m.trips, 0);
  const bookedYtd = thisYear.reduce((n, m) => n + m.bookedCents, 0);
  const thisMonth = months[months.length - 1];
  const daysInMonth = Number(formatInTimeZone(endOfMonth(now), tz, "d"));
  const hours90 = days.filter((d) => !d.future).slice(-90).reduce((n, d) => n + d.hours, 0);

  const policy = await getPolicy(db);
  return {
    upcoming,
    days,
    months,
    fromCents: allInFromCents({
      rates: boat.rates,
      cleaningFeeCents: boat.cleaningFeeCents,
      serviceFeeBps: policy.serviceFeeBps,
    }),
    kpis: {
      tripsYtd,
      bookedYtdCents: bookedYtd,
      avgTripCents: tripsYtd > 0 ? Math.round(bookedYtd / tripsYtd) : 0,
      hours90: Math.round(hours90),
      // Booked share of a 12-hour charter day (8 AM–8 PM), this month.
      utilizationPct: Math.min(100, Math.round(((thisMonth?.hours ?? 0) / (daysInMonth * 12)) * 100)),
    },
  };
}
