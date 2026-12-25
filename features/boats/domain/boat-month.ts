import { formatInTimeZone } from "date-fns-tz";
import {
  layoutRow,
  type GridItem,
  type GridItemKind,
  type PlacedItem,
} from "@/features/availability/domain/fleet-calendar";
import type { LocalDate } from "@/shared/domain/local-time";
import { withZone, withZoneIfAway } from "@/shared/domain/zone";

/**
 * The boat page's month grid (PORTALS 9.8), pure: the month in Sunday-first
 * weeks, and what each day shows. The items are the Calendar pill's
 * (getFleetCalendar), placed on the boat's clock by layoutRow.
 */

export interface MonthCellItem {
  kind: GridItemKind;
  /** The trip boat, block, hold or imported event. */
  id: string;
  tripId: string | null;
  /** The word in the cell: the trip's ref, "Quote sent", "Owner using it", an import's name. */
  text: string;
  startsAt: Date;
  endsAt: Date;
}

export interface MonthCell {
  date: LocalDate;
  day: number;
  past: boolean;
  today: boolean;
  /** What the day shows: a trip first, then a hold, a block, an imported event. Null when free. */
  top: MonthCellItem | null;
  /** Everything on the day in words, for hover and screen readers; empty when free. */
  label: string;
}

// Busy is a broker's (calendar-scope); the boat page is the admin's, who never gets it.
const RANK: Record<GridItemKind, number> = { trip: 0, hold: 1, block: 2, import: 3, busy: 4 };

function cellText(p: PlacedItem): string {
  switch (p.item.kind) {
    case "trip":
      return p.item.tripRef ?? "Checkout";
    case "hold":
      return p.sub ?? "Held";
    default:
      return p.title;
  }
}

/** 0 for Sunday. */
function weekday(d: LocalDate): number {
  return new Date(`${d}T00:00:00Z`).getUTCDay();
}

/**
 * The month's days as weeks of seven, Sunday first, with null before the 1st
 * and after the last day. `days` is every day of one month, in order.
 */
export function boatMonthWeeks(
  days: readonly LocalDate[],
  items: readonly GridItem[],
  timezone: string,
  today: LocalDate
): (MonthCell | null)[][] {
  if (days.length === 0) return [];
  const { placed } = layoutRow(items, days, timezone);
  const onDay: PlacedItem[][] = days.map(() => []);
  for (const p of placed) {
    for (let d = p.first; d < p.first + p.span; d++) onDay[d].push(p);
  }
  const cells: (MonthCell | null)[] = days.map((date, i) => {
    const there = [...onDay[i]].sort(
      (a, b) =>
        RANK[a.item.kind] - RANK[b.item.kind] ||
        a.item.startsAt.getTime() - b.item.startsAt.getTime()
    );
    const first = there[0];
    return {
      date,
      day: Number(date.slice(8, 10)),
      past: date < today,
      today: date === today,
      top: first
        ? {
            kind: first.item.kind,
            id: first.item.id,
            tripId: first.item.tripId,
            text: cellText(first),
            startsAt: first.item.startsAt,
            endsAt: first.item.endsAt,
          }
        : null,
      label: there.map((p) => p.label).join("; "),
    };
  });
  const padded = [...Array.from({ length: weekday(days[0]) }, () => null), ...cells];
  while (padded.length % 7 !== 0) padded.push(null);
  return Array.from({ length: padded.length / 7 }, (_, w) => padded.slice(w * 7, w * 7 + 7));
}

/**
 * "Mar 3, 9:00 AM – Mar 5, 5:00 PM", or "Mar 3 – Mar 5" for whole days, on the boat's clock. Times
 * name their zone for an owner ("always"), and for staff when it isn't the team's ("away").
 */
export function formatBlockRange(
  startsAt: Date,
  endsAt: Date,
  timezone: string,
  zone: "always" | "away" = "away"
): string {
  const time = (d: Date) => formatInTimeZone(d, timezone, "HH:mm");
  if (time(startsAt) === "00:00" && time(endsAt) === "00:00") {
    const from = formatInTimeZone(startsAt, timezone, "MMM d");
    const to = formatInTimeZone(new Date(endsAt.getTime() - 1), timezone, "MMM d");
    return from === to ? `${from}, all day` : `${from} – ${to}`;
  }
  const sameDay =
    formatInTimeZone(startsAt, timezone, "yyyy-MM-dd") ===
    formatInTimeZone(endsAt, timezone, "yyyy-MM-dd");
  const name = zone === "always" ? withZone : withZoneIfAway;
  return `${formatInTimeZone(startsAt, timezone, "MMM d, h:mm a")} – ${name(endsAt, timezone, sameDay ? "h:mm a" : "MMM d, h:mm a")}`;
}
