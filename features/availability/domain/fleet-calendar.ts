import { formatInTimeZone } from "date-fns-tz";
import {
  addDays,
  diffDays,
  localDate,
  monthDays,
  monthOf,
  shiftMonth,
  type LocalDate,
} from "@/shared/domain/local-time";
import type { BusyKind } from "@/shared/domain/values";
import { awayZone } from "@/shared/domain/zone";
import { BLOCK_WORDS } from "./free-boats";
import { compactTimeLabel } from "./slot";

/**
 * The Calendar's boats × days grid (PORTALS 9.5), pure: which days a range
 * shows, and where each trip, hold, block and imported event sits on its
 * boat's row, in the boat's own time zone. An item covering several days is
 * one bar across them; items that share a day stack in lanes.
 */

/** 14 days (the default), a week, or the month. */
export const GRID_RANGES = ["14", "week", "month"] as const;

export type GridRange = (typeof GRID_RANGES)[number];

export const GRID_RANGE_LABELS: Record<GridRange, string> = {
  "14": "14 days",
  week: "Week",
  month: "Month",
};

/** The days on screen: from `from` for 14 or 7 days, or the whole month `from` is in. */
export function gridDays(from: LocalDate, range: GridRange): LocalDate[] {
  const month = monthDays(monthOf(from));
  const first = range === "month" ? month.first : from;
  const count = range === "month" ? diffDays(month.next, first) : range === "week" ? 7 : 14;
  return Array.from({ length: count }, (_, i) => addDays(first, i));
}

/** Where the arrows go: a range back or on (a month at a time on Month). */
export function shiftGrid(from: LocalDate, range: GridRange, by: -1 | 1): LocalDate {
  if (range === "month") return monthDays(shiftMonth(monthOf(from), by)).first;
  return addDays(from, by * (range === "week" ? 7 : 14));
}

/** "Nov 5 – Nov 18", "November 2026". */
export function gridTitle(days: readonly LocalDate[], range: GridRange): string {
  const fmt = (d: LocalDate, pattern: Intl.DateTimeFormatOptions) => {
    const [y, m, day] = d.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString("en-US", { ...pattern, timeZone: "UTC" });
  };
  if (range === "month") return fmt(days[0], { month: "long", year: "numeric" });
  return `${fmt(days[0], { month: "short", day: "numeric" })} – ${fmt(days[days.length - 1], { month: "short", day: "numeric" })}`;
}

/** The UTC bounds to read for the days, with a day's slack each side for any zone. */
export function gridReadRange(days: readonly LocalDate[]): { from: Date; to: Date } {
  const DAY_MS = 86_400_000;
  return {
    from: new Date(Date.parse(`${days[0]}T00:00:00Z`) - DAY_MS),
    to: new Date(Date.parse(`${days[days.length - 1]}T00:00:00Z`) + 2 * DAY_MS),
  };
}

/** "busy": anything that isn't the viewer's own, on a broker's Calendar (calendar-scope). */
export type GridItemKind = "trip" | "hold" | "block" | "import" | "busy";

/** One thing on a boat's calendar, as the door hands it over. */
export interface GridItem {
  id: string;
  boatId: string;
  kind: GridItemKind;
  startsAt: Date;
  endsAt: Date;
  /** The trip it opens; null for blocks, imports and a checkout still hidden. */
  tripId: string | null;
  tripRef: string | null;
  guestName: string | null;
  busyKind: BusyKind | null;
  /** A block's note, or an imported event's summary. */
  note: string | null;
  /** A trip clashing with an imported calendar (or the imported event it clashes with). */
  clash: boolean;
  /** A hold while the boat's owner is asked (PORTALS 7.5): "Owner asked", not "Quote sent". */
  ownerAsked?: boolean;
}

export interface PlacedItem {
  item: GridItem;
  /** The first day column it covers (0-based) and how many it spans. */
  first: number;
  span: number;
  lane: number;
  /** The bold line: "10a–2p", "Held for Omar", "Owner using it", "Boatsetter", "Busy". */
  title: string;
  /** The muted line, or null: the guest, "Quote sent", "Owner asked", "2p–6p". */
  sub: string | null;
  /** The whole thing in words, for hover and screen readers. */
  label: string;
}

const HOLD_WORDS: Partial<Record<BusyKind, string>> = {
  QUOTE_HOLD: "Quote sent",
  CHECKOUT_HOLD: "Checking out",
  PAYMENT_CLEARING: "Payment clearing",
};

function firstName(name: string | null): string | null {
  const first = name?.trim().split(/\s+/)[0];
  return first ? first : null;
}

/** The last local day an item covers: ending exactly at midnight belongs to the day before. */
function lastDay(item: GridItem, timezone: string): LocalDate {
  const start = localDate(item.startsAt, timezone);
  const end = localDate(new Date(item.endsAt.getTime() - 1), timezone);
  return end < start ? start : end;
}

/** "10a–2p" within a day, else "Sat 10a–Sun 10a". */
function compactSpan(item: GridItem, timezone: string): string {
  const startDay = localDate(item.startsAt, timezone);
  const at = (d: Date, withDay: boolean) =>
    `${withDay ? `${formatInTimeZone(d, timezone, "EEE")} ` : ""}${compactTimeLabel(d, timezone)}`;
  const oneDay = startDay === lastDay(item, timezone);
  return `${at(item.startsAt, !oneDay)}–${at(item.endsAt, !oneDay)}`;
}

/** Covers whole local days: from midnight to midnight. */
function wholeDays(item: GridItem, timezone: string): boolean {
  return (
    formatInTimeZone(item.startsAt, timezone, "HH:mm") === "00:00" &&
    formatInTimeZone(item.endsAt, timezone, "HH:mm") === "00:00"
  );
}

/** The two lines an item shows, and its words. */
export function itemText(item: GridItem, timezone: string): Pick<PlacedItem, "title" | "sub" | "label"> {
  const span = compactSpan(item, timezone);
  // The full words name the boat's zone when it isn't the team's; the bar itself has no room.
  const away = awayZone(item.startsAt, timezone) ?? awayZone(item.endsAt, timezone);
  const when = away ? `${span} ${away}` : span;
  const guest = firstName(item.guestName);
  const clash = item.clash ? " · clashes with an imported calendar" : "";
  switch (item.kind) {
    case "trip": {
      const who = item.tripId ? (guest ?? item.tripRef) : "Checkout";
      return {
        title: span,
        sub: who,
        label: `${[item.tripRef, item.guestName].filter(Boolean).join(" · ") || "Checkout in progress"}, ${when}${clash}`,
      };
    }
    case "hold": {
      const why = item.ownerAsked ? "Owner asked" : (item.busyKind && HOLD_WORDS[item.busyKind]) || "Held";
      const title = guest ? `Held for ${guest}` : "Held";
      return { title, sub: why, label: `${title} · ${why}, ${when}${clash}` };
    }
    case "block": {
      const title = item.note?.trim() || (item.busyKind && BLOCK_WORDS[item.busyKind]) || "Blocked";
      const sub = wholeDays(item, timezone) ? null : span;
      return { title, sub, label: `${title}, ${when}` };
    }
    case "import": {
      const title = item.note?.trim() || "Imported";
      return { title, sub: span, label: `${title} (imported calendar), ${when}${clash}` };
    }
    case "busy":
      return { title: "Busy", sub: wholeDays(item, timezone) ? null : span, label: `Busy, ${when}` };
  }
}

/**
 * A boat's row: each item on the visible days it covers, in the first free
 * lane (items by start), and which days have anything on them. Items wholly
 * outside the days are left out.
 */
export function layoutRow(
  items: readonly GridItem[],
  days: readonly LocalDate[],
  timezone: string
): { placed: PlacedItem[]; lanes: number; busyDays: boolean[] } {
  const firstDay = days[0];
  const busyDays = days.map(() => false);
  const laneEnds: number[] = [];
  const placed: PlacedItem[] = [];
  const sorted = [...items].sort(
    (a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.id.localeCompare(b.id)
  );
  for (const item of sorted) {
    const from = Math.max(0, diffDays(localDate(item.startsAt, timezone), firstDay));
    const to = Math.min(days.length - 1, diffDays(lastDay(item, timezone), firstDay));
    if (to < 0 || from > days.length - 1 || to < from) continue;
    let lane = laneEnds.findIndex((end) => end < from);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(to);
    } else {
      laneEnds[lane] = to;
    }
    for (let d = from; d <= to; d++) busyDays[d] = true;
    placed.push({ item, first: from, span: to - from + 1, lane, ...itemText(item, timezone) });
  }
  return { placed, lanes: Math.max(1, laneEnds.length), busyDays };
}

/** "Today" for today, else the short weekday; then "Nov 5". */
export function dayHeading(day: LocalDate, today: LocalDate): { top: string; bottom: string } {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return {
    top: day === today ? "Today" : date.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
    bottom: date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }),
  };
}

/** Saturday or Sunday. */
export function isWeekend(day: LocalDate): boolean {
  const [y, m, d] = day.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return weekday === 0 || weekday === 6;
}
