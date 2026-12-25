"use client";

import { useMemo } from "react";
import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import { layoutRow, type PlacedItem } from "@/features/availability/domain/fleet-calendar";
import { dateLabel } from "@/features/availability/domain/slot";
import type { FleetCalendarVM } from "@/features/availability/fleet.types";
import { ITEM_TONES } from "@/features/availability/components/CalendarKey";
import { localDate, type LocalDate } from "@/shared/domain/local-time";
import { awayZone } from "@/shared/domain/zone";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { cn } from "@/shared/lib/utils/general-utils";
import { itemHref } from "./FleetGrid";

/**
 * The Calendar on a phone (PORTALS 9.5): a day list. A day with something on
 * lists it, a row each: what it is (the guest, "Held for Omar", "Owner using
 * it"), then when and on which boat. A run of days with nothing on is one
 * quiet line ("Sat, Oct 31 – Fri, Nov 6 · Every boat free"), so the busy days
 * stand out; a range with nothing on at all is one muted line. Find sits
 * above it.
 */

/** "Wed, Oct 28", with the year only when it isn't this one. */
function dayWords(day: LocalDate, today: LocalDate): string {
  return day.slice(0, 4) === today.slice(0, 4)
    ? dateLabel(day)
    : `${dateLabel(day)}, ${day.slice(0, 4)}`;
}

/** "Oct 30", with the year only when it isn't this one. */
function monthDay(day: LocalDate, today: LocalDate): string {
  return dayWords(day, today).replace(/^\w+, /, "");
}

type DayItem = { placed: PlacedItem; boatName: string; timezone: string };

/** The list's lines: a busy day with its items, or a run of free days (one day or more). */
type Line =
  | { kind: "busy"; day: LocalDate; items: DayItem[] }
  | { kind: "free"; from: LocalDate; to: LocalDate };

/**
 * "9:00 AM–5:00 PM" on the boat's clock, with its zone when that isn't the team's; "Fri 9:00 AM–Sun
 * 5:00 PM" across days; "All day" for whole days.
 */
function whenWords(p: PlacedItem, timezone: string): string {
  const { startsAt, endsAt } = p.item;
  const clock = (at: Date) => formatInTimeZone(at, timezone, "h:mm a");
  const midnight = (at: Date) => formatInTimeZone(at, timezone, "HH:mm") === "00:00";
  if (midnight(startsAt) && midnight(endsAt)) return "All day";
  const sameDay =
    localDate(startsAt, timezone) === localDate(new Date(endsAt.getTime() - 1), timezone);
  const away = awayZone(startsAt, timezone) ?? awayZone(endsAt, timezone);
  const zone = away ? ` ${away}` : "";
  if (sameDay) return `${clock(startsAt)}–${clock(endsAt)}${zone}`;
  const at = (d: Date) => `${formatInTimeZone(d, timezone, "EEE")} ${clock(d)}`;
  return `${at(startsAt)}–${at(endsAt)}${zone}`;
}

/**
 * The row's bold line: who a trip is for; a hold with why ("Held for Omar · Owner asked");
 * else the item's own title (a block's, an import's or a Busy's sub is its time).
 */
function whatWords(p: PlacedItem): string {
  if (p.item.kind === "trip") return p.sub ?? p.title;
  if (p.item.kind === "hold" && p.sub) return `${p.title} · ${p.sub}`;
  return p.title;
}

export function CalendarDayList({ vm, dim }: { vm: FleetCalendarVM; dim: boolean }) {
  const lines = useMemo(() => {
    const days = vm.days.map((day) => ({ day, items: [] as DayItem[] }));
    for (const row of vm.rows) {
      const { placed } = layoutRow(row.items, vm.days, row.timezone);
      for (const p of placed) {
        for (let i = p.first; i < p.first + p.span; i++)
          days[i].items.push({ placed: p, boatName: row.name, timezone: row.timezone });
      }
    }
    const out: Line[] = [];
    for (const { day, items } of days) {
      if (items.length > 0) {
        items.sort((a, b) => a.placed.item.startsAt.getTime() - b.placed.item.startsAt.getTime());
        out.push({ kind: "busy", day, items });
        continue;
      }
      const last = out.at(-1);
      if (last?.kind === "free") last.to = day;
      else out.push({ kind: "free", from: day, to: day });
    }
    return out;
  }, [vm]);

  const dayName = (day: LocalDate) => (day === vm.today ? "Today" : dayWords(day, vm.today));

  if (lines.length === 1 && lines[0].kind === "free") {
    const { from, to } = lines[0];
    return (
      <EmptyLine className={cn("py-3 transition-opacity", dim && "opacity-50")}>
        {from === to
          ? `Every boat is free ${monthDay(from, vm.today)}.`
          : `Every boat is free ${monthDay(from, vm.today)} – ${monthDay(to, vm.today)}.`}
      </EmptyLine>
    );
  }

  return (
    <ol className={cn("flex flex-col transition-opacity", dim && "opacity-50")}>
      {lines.map((line) => {
        if (line.kind === "free") {
          return (
            <li
              key={line.from}
              className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-glass-border py-3 text-muted-foreground last:border-b-0"
            >
              <span className="text-sm font-medium">
                {line.from === line.to
                  ? dayName(line.from)
                  : `${dayName(line.from)} – ${dayName(line.to)}`}
              </span>
              <span className="text-[13px]">Every boat free</span>
            </li>
          );
        }
        const { day, items } = line;
        return (
          <li
            key={day}
            className="flex flex-col gap-2 border-b border-glass-border py-3 last:border-b-0"
          >
            <h3 className="text-sm font-semibold">
              <span className={cn(day === vm.today ? "text-primary-strong" : "text-foreground")}>
                {dayName(day)}
              </span>
            </h3>
            <ul className="flex flex-col gap-1.5">
              {items.map(({ placed, boatName, timezone }) => {
                const href = itemHref(placed, day, vm);
                const body = (
                  <>
                    <span className="truncate text-sm font-semibold">{whatWords(placed)}</span>
                    <span className="truncate text-[13px] text-muted-foreground">
                      {whenWords(placed, timezone)} · {boatName}
                    </span>
                  </>
                );
                const className = cn(
                  "flex min-h-11 min-w-0 flex-col justify-center rounded-2xl px-3.5 py-2",
                  ITEM_TONES[placed.item.kind],
                  placed.item.clash && "ring-2 ring-destructive"
                );
                return (
                  <li key={`${placed.item.id}-${day}`}>
                    {href ? (
                      <Link href={href} aria-label={placed.label} className={className}>
                        {body}
                      </Link>
                    ) : (
                      <span aria-label={placed.label} className={className}>
                        {body}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}
