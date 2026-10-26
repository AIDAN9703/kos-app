"use client";

import { useMemo } from "react";
import Link from "next/link";
import { layoutRow, type PlacedItem } from "@/features/availability/domain/fleet-calendar";
import { dateLabel } from "@/features/availability/domain/slot";
import type { FleetCalendarVM } from "@/features/availability/fleet.types";
import { cn } from "@/shared/lib/utils/general-utils";
import { ITEM_TONES } from "./FleetGrid";

/**
 * The Calendar on a phone (PORTALS 9.5): a day list. Each day says how many
 * boats have nothing on ("Sat, Nov 21 · 9 boats free"), then what's on, a
 * row each: the item's two lines and its boat. Find sits above it.
 */
export function CalendarDayList({ vm, dim }: { vm: FleetCalendarVM; dim: boolean }) {
  const days = useMemo(() => {
    const out = vm.days.map((day) => ({ day, free: 0, items: [] as { placed: PlacedItem; boatName: string }[] }));
    for (const row of vm.rows) {
      const { placed, busyDays } = layoutRow(row.items, vm.days, row.timezone);
      busyDays.forEach((busy, i) => {
        if (!busy) out[i].free += 1;
      });
      for (const p of placed) {
        for (let i = p.first; i < p.first + p.span; i++) out[i].items.push({ placed: p, boatName: row.name });
      }
    }
    for (const d of out) d.items.sort((a, b) => a.placed.item.startsAt.getTime() - b.placed.item.startsAt.getTime());
    return out;
  }, [vm]);

  return (
    <ol className={cn("flex flex-col gap-4 transition-opacity", dim && "opacity-50")}>
      {days.map(({ day, free, items }) => (
        <li key={day} className="flex flex-col gap-2">
          <h3 className={cn("px-1 text-[13px] font-semibold", day === vm.today ? "text-primary-strong" : "text-foreground/85")}>
            {day === vm.today ? "Today" : dateLabel(day)} · {free} boat{free === 1 ? "" : "s"} free
          </h3>
          {items.length > 0 ? (
            <ul className="flex flex-col gap-1.5">
              {items.map(({ placed, boatName }) => {
                const href =
                  placed.item.kind === "trip" || placed.item.kind === "hold"
                    ? placed.item.tripId
                      ? `/admin/trips/${placed.item.tripId}`
                      : null
                    : `/admin/boats/${placed.item.boatId}/calendar`;
                const body = (
                  <>
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-semibold">{placed.title}</span>
                      {placed.sub ? <span className="text-muted-foreground"> · {placed.sub}</span> : null}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{boatName}</span>
                  </>
                );
                const className = cn(
                  "flex min-h-11 items-center gap-3 rounded-2xl px-3.5 py-2 text-sm",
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
          ) : null}
        </li>
      ))}
    </ol>
  );
}
