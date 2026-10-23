import { formatInTimeZone } from "date-fns-tz";
import type { BusyRow } from "@/features/availability/queries/busy-time.reads";
import type { ImportClash } from "@/features/availability/queries/imported-events.reads";
import type { CalendarItem } from "@/features/trips/board.types";
import { BUSY_KIND_LABELS, formatBoatWhen, STAGE_LABELS } from "@/features/trips/trip-presentation";
import { nextDay } from "./calendar-days";

/**
 * What the admin calendar draws, worked out from getStaffCalendar's answer
 * (pure, client-safe): each item on every local day it covers, in its boat's
 * own zone, with its tone, its time on that day, where it opens and whether
 * it clashes with an imported event.
 */

export interface CalendarData {
  trips: CalendarItem[];
  busy: BusyRow[];
  imports: ImportClash[];
  timezones: Record<string, string>;
}

export type ChipTone = "booked" | "completed" | "hold" | "block" | "imported" | "clash";

export interface DayChip {
  key: string;
  item: CalendarItem;
  tone: ChipTone;
  /** "10a", "From 10a", "All day", "Until 2p". */
  time: string;
  /** Where a click goes; null for a checkout still in progress. */
  href: string | null;
  /** The hover text: what it is, when, and anything wrong with it. */
  title: string;
  /** Where the chip sorts within the day (its start). */
  sortAt: number;
}

/** The legend's order and words. */
export const CHIP_LEGEND: { tone: ChipTone; label: string }[] = [
  { tone: "booked", label: "Booked" },
  { tone: "completed", label: "Completed" },
  { tone: "hold", label: "Hold" },
  { tone: "block", label: "Blocked" },
  { tone: "imported", label: "Imported" },
  { tone: "clash", label: "Clash" },
];

/** Semantic tones (the theme's colors), never palette shades. */
export const CHIP_TONE_CLASSES: Record<ChipTone, string> = {
  booked: "bg-primary/15 text-primary-strong ring-primary/30",
  completed: "bg-foreground/10 text-foreground/80 ring-foreground/15",
  hold: "bg-info/15 text-info ring-info/30",
  block: "bg-muted text-muted-foreground ring-border",
  imported: "bg-glass-inset text-muted-foreground ring-glass-border",
  clash: "bg-destructive/15 text-destructive ring-destructive",
};

const FALLBACK_TIMEZONE = "America/New_York";

/** "10a", "2:30p". */
function shortTime(at: Date, timezone: string): string {
  return formatInTimeZone(at, timezone, "h:mmaaaaa").replace(":00", "");
}

function localDay(at: Date, timezone: string): string {
  return formatInTimeZone(at, timezone, "yyyy-MM-dd");
}

/** The last local day an item covers: an end at exactly midnight belongs to the day before. */
function lastDay(item: CalendarItem, timezone: string): string {
  const end = new Date(item.endsAt.getTime() - 1);
  const startDay = localDay(item.startsAt, timezone);
  const endDay = localDay(end, timezone);
  return endDay < startDay ? startDay : endDay;
}

function toneOf(item: CalendarItem, clash: boolean): ChipTone {
  if (clash) return "clash";
  if (item.kind === "HOLD") return "hold";
  if (item.kind === "BLOCK") return "block";
  if (item.kind === "IMPORTED") return "imported";
  return item.stage === "COMPLETED" ? "completed" : "booked";
}

/** A trip or hold opens its trip; a block or an imported event, the boat's calendar, where blocks are removed and syncs fixed. */
function hrefOf(item: CalendarItem): string | null {
  if (item.kind === "TRIP" || item.kind === "HOLD") return item.tripId ? `/admin/trips/${item.tripId}` : null;
  return `/admin/boats/${item.boatId}/calendar`;
}

/**
 * Which items clash with an imported event: the imported events themselves
 * (by boat and time), and the trips and holds whose time, turnaround
 * included, they overlap.
 */
export function clashingItemIds(data: Pick<CalendarData, "trips" | "busy" | "imports">): Set<string> {
  const out = new Set<string>();
  if (data.imports.length === 0) return out;
  const busyUntil = new Map(
    data.busy.filter((b) => b.tripBoatId !== null).map((b) => [b.tripBoatId as string, b.busyUntil.getTime()])
  );
  for (const item of data.trips) {
    if (item.kind === "IMPORTED") {
      const hit = data.imports.some(
        (c) =>
          c.boatId === item.boatId &&
          c.startsAt.getTime() === item.startsAt.getTime() &&
          c.endsAt.getTime() === item.endsAt.getTime()
      );
      if (hit) out.add(item.id);
      continue;
    }
    if (item.kind !== "TRIP" && item.kind !== "HOLD") continue;
    if (item.stage === "COMPLETED") continue;
    const until = busyUntil.get(item.id) ?? item.endsAt.getTime();
    const hit = data.imports.some(
      (c) => c.boatId === item.boatId && c.startsAt.getTime() < until && c.endsAt.getTime() > item.startsAt.getTime()
    );
    if (hit) out.add(item.id);
  }
  return out;
}

function titleOf(item: CalendarItem, timezone: string, clash: boolean, hold: BusyRow | undefined): string {
  const when = formatBoatWhen(item.startsAt, item.endsAt, timezone);
  const parts = [item.label, item.boatName, when];
  if (item.kind === "TRIP" && item.stage) parts.push(STAGE_LABELS[item.stage]);
  if (item.kind === "HOLD") {
    const kind = item.busyKind ? BUSY_KIND_LABELS[item.busyKind] : "Hold";
    const until = hold?.expiresAt ? `, until ${formatInTimeZone(hold.expiresAt, timezone, "MMM d, h:mm a")}` : "";
    parts.push(`${kind}${until}`);
  }
  if (clash) parts.push("Clashes with an imported calendar");
  return parts.filter(Boolean).join(" · ");
}

/** Every chip on each visible day, by start within the day. */
export function chipsByDay(data: CalendarData, days: readonly string[]): Map<string, DayChip[]> {
  const visible = new Set(days);
  const first = days[0];
  const last = days[days.length - 1];
  const clashes = clashingItemIds(data);
  const holds = new Map(data.busy.filter((b) => b.tripBoatId !== null).map((b) => [b.tripBoatId as string, b]));
  const out = new Map<string, DayChip[]>();

  for (const item of data.trips) {
    const timezone = data.timezones[item.boatId] ?? FALLBACK_TIMEZONE;
    const startDay = localDay(item.startsAt, timezone);
    const endDay = lastDay(item, timezone);
    const clash = clashes.has(item.id);
    const tone = toneOf(item, clash);
    const href = hrefOf(item);
    const title = titleOf(item, timezone, clash, holds.get(item.id));
    const multiDay = endDay !== startDay;

    // Walk only the visible part of a long block.
    let day = startDay < first ? first : startDay;
    const stop = endDay > last ? last : endDay;
    for (let guard = 0; day <= stop && guard < 400; guard++, day = nextDay(day)) {
      if (!visible.has(day)) continue;
      const time = !multiDay
        ? shortTime(item.startsAt, timezone)
        : day === startDay
          ? `From ${shortTime(item.startsAt, timezone)}`
          : day === endDay
            ? `Until ${shortTime(item.endsAt, timezone)}`
            : "All day";
      const chip: DayChip = {
        key: `${item.kind}-${item.id}-${day}`,
        item,
        tone,
        time,
        href,
        title,
        sortAt: day === startDay ? item.startsAt.getTime() : 0,
      };
      out.set(day, [...(out.get(day) ?? []), chip]);
    }
  }
  for (const list of out.values()) list.sort((a, b) => a.sortAt - b.sortAt || a.item.boatName.localeCompare(b.item.boatName));
  return out;
}
