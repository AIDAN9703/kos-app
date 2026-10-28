"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BlockDatesDialog } from "@/features/availability/components/BlockDatesDialog";
import { BoatThumb } from "@/features/availability/components/FreeBoats";
import {
  dayHeading,
  isWeekend,
  layoutRow,
  type GridItemKind,
  type PlacedItem,
} from "@/features/availability/domain/fleet-calendar";
import { DEFAULT_START_MINUTE, type SlotLength } from "@/features/availability/domain/slot";
import type { FleetCalendarRow, FleetCalendarVM } from "@/features/availability/fleet.types";
import { atLocalMinutes, type LocalDate } from "@/shared/domain/local-time";
import { cn } from "@/shared/lib/utils/general-utils";
import { boatCalendarHref } from "@/features/boats/domain/boat-page";
import { newTripHref } from "../composer/composer-href";

/**
 * The Calendar's boats × days grid (PORTALS 9.5). Each boat is a row: its
 * photo and name (opening the boat), then a column per day. Trips are gold,
 * holds dashed, blocks hatched and imported events striped; one that clashes
 * with an imported calendar has a red ring. Click an empty day to start a
 * trip there; admins drag across a row to block days. In the broker portal
 * boats don't open and other people's trips are "Booked" (calendar-scope).
 * From md up: phones get the day list.
 */

/** The tone of each kind of item (and the legend's swatches). */
export const ITEM_TONES: Record<GridItemKind, string> = {
  trip: "bg-primary/20 ring-1 ring-inset ring-primary/50 hover:bg-primary/30",
  hold: "border border-dashed border-primary/70",
  block:
    "ring-1 ring-inset ring-glass-border [background-image:repeating-linear-gradient(135deg,var(--glass-strong)_0_5px,transparent_5px_10px)]",
  import:
    "ring-1 ring-inset ring-info/35 [background-image:repeating-linear-gradient(90deg,color-mix(in_srgb,var(--info)_18%,transparent)_0_2px,color-mix(in_srgb,var(--info)_5%,transparent)_2px_7px)]",
};

const TITLE_TONES: Record<GridItemKind, string> = {
  trip: "text-primary-strong",
  hold: "text-foreground",
  block: "text-foreground/85",
  import: "text-info",
};

/** Where the grid's links go (FleetCalendarVM): the portal's trips, and whether boats open. */
export type GridLinks = Pick<FleetCalendarVM, "tripsBase" | "opensBoats">;

/**
 * Where an item opens: a trip or hold its trip; a block or an import the
 * boat page's calendar, at the month of `day` (its first day on the grid),
 * for viewers who open boats. A broker's blocks, imports and other people's
 * trips open nothing.
 */
export function itemHref(p: PlacedItem, day: LocalDate, links: GridLinks): string | null {
  if (p.item.kind === "trip" || p.item.kind === "hold") {
    return p.item.tripId ? `${links.tripsBase}/${p.item.tripId}` : null;
  }
  return links.opensBoats ? boatCalendarHref(p.item.boatId, day) : null;
}

function GridItemPill({ placed, day, links }: { placed: PlacedItem; day: LocalDate; links: GridLinks }) {
  const href = itemHref(placed, day, links);
  const style: CSSProperties = {
    gridColumn: `${placed.first + 2} / span ${placed.span}`,
    gridRow: placed.lane + 1,
  };
  const className = cn(
    "relative z-10 m-1 flex min-w-0 flex-col justify-center overflow-hidden rounded-xl px-2 py-1 text-[11.5px] leading-tight transition-colors",
    ITEM_TONES[placed.item.kind],
    placed.item.clash && "ring-2 ring-destructive"
  );
  const body = (
    <>
      <span className={cn("truncate font-semibold", TITLE_TONES[placed.item.kind])}>{placed.title}</span>
      {placed.sub ? <span className="truncate text-[11px] text-muted-foreground">{placed.sub}</span> : null}
    </>
  );
  return href ? (
    <Link href={href} title={placed.label} aria-label={placed.label} className={className} style={style}>
      {body}
    </Link>
  ) : (
    <span title={placed.label} aria-label={placed.label} className={className} style={style}>
      {body}
    </span>
  );
}

/** A Find slot to start trips with, or null for the day's default 10 AM. */
export interface GridSlot {
  startMinute: number;
  length: SlotLength;
  guests: number;
}

/** The row's first cell: the boat's photo and name, opening the boat for viewers who may. */
function BoatName({ row, lanes, opens }: { row: FleetCalendarRow; lanes: number; opens: boolean }) {
  const className = "group sticky left-0 z-20 flex min-w-0 items-center gap-2.5 bg-glass-surface py-2 pl-3 pr-2";
  const style = { gridColumn: 1, gridRow: `1 / span ${lanes}` };
  const body = (
    <>
      <BoatThumb image={row.image} sizes="32px" className="size-8 rounded-[10px]" />
      <span className="min-w-0">
        <span className={cn("block truncate text-sm font-semibold leading-tight", opens && "group-hover:text-primary-strong")}>
          {row.name}
        </span>
        {row.model ? <span className="block truncate text-xs text-muted-foreground">{row.model}</span> : null}
      </span>
    </>
  );
  return opens ? (
    <Link href={`/admin/boats/${row.boatId}`} className={className} style={style}>
      {body}
    </Link>
  ) : (
    <div className={className} style={style}>
      {body}
    </div>
  );
}

interface Drag {
  boatId: string;
  from: number;
  to: number;
}

function BoatRow({
  row,
  days,
  dayWords,
  today,
  links,
  drag,
  onCellDown,
  onCellEnter,
  onCellClick,
}: {
  row: FleetCalendarRow;
  days: LocalDate[];
  links: GridLinks;
  /** "Thu Nov 5", for each day's label. */
  dayWords: string[];
  today: LocalDate;
  drag: Drag | null;
  onCellDown: (e: React.PointerEvent, row: FleetCalendarRow, day: number) => void;
  onCellEnter: (row: FleetCalendarRow, day: number) => void;
  onCellClick: (row: FleetCalendarRow, day: number) => void;
}) {
  const { placed, lanes } = useMemo(() => layoutRow(row.items, days, row.timezone), [row, days]);
  const dragged = drag?.boatId === row.boatId ? [Math.min(drag.from, drag.to), Math.max(drag.from, drag.to)] : null;
  return (
    <div
      className="grid border-t border-glass-border"
      style={{
        gridTemplateColumns: `152px repeat(${days.length}, minmax(76px, 1fr))`,
        gridTemplateRows: `repeat(${lanes}, minmax(${lanes === 1 ? 64 : 44}px, auto))`,
      }}
    >
      <BoatName row={row} lanes={lanes} opens={links.opensBoats} />
      {days.map((day, index) => {
        const inDrag = dragged !== null && index >= dragged[0] && index <= dragged[1];
        return (
          <button
            key={day}
            type="button"
            aria-label={`New trip, ${row.name}, ${dayWords[index]}`}
            title={`New trip on ${row.name}`}
            onPointerDown={(e) => onCellDown(e, row, index)}
            onPointerEnter={() => onCellEnter(row, index)}
            onClick={() => onCellClick(row, index)}
            className={cn(
              "m-1 rounded-xl transition-colors hover:bg-glass-strong focus-visible:outline-2 focus-visible:outline-primary",
              day === today ? "bg-primary/10" : isWeekend(day) ? "bg-glass-inset" : "bg-glass-inset/50",
              inDrag && "bg-primary/25 ring-1 ring-inset ring-primary/60"
            )}
            style={{ gridColumn: index + 2, gridRow: `1 / span ${lanes}` }}
          />
        );
      })}
      {placed.map((p) => (
        <GridItemPill key={`${p.item.kind}-${p.item.id}`} placed={p} day={days[p.first]} links={links} />
      ))}
    </div>
  );
}

export function FleetGrid({
  vm,
  slot,
  dim,
}: {
  vm: FleetCalendarVM;
  /** Find's slot: new trips start at its time, length and group. */
  slot: GridSlot | null;
  /** The next range or filter is loading. */
  dim: boolean;
}) {
  const router = useRouter();
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [block, setBlock] = useState<{ row: FleetCalendarRow; from: LocalDate; to: LocalDate } | null>(null);
  const dayWords = useMemo(
    () =>
      vm.days.map((d) => {
        const h = dayHeading(d, "");
        return `${h.top} ${h.bottom}`;
      }),
    [vm.days]
  );

  const startTrip = useCallback(
    (row: FleetCalendarRow, index: number) => {
      const day = vm.days[index];
      router.push(
        newTripHref(
          {
            boatId: row.boatId,
            startsAt: atLocalMinutes(day, slot?.startMinute ?? DEFAULT_START_MINUTE, row.timezone),
            length: slot?.length ?? null,
            guests: slot?.guests ?? null,
          },
          vm.tripsBase
        )
      );
    },
    [router, slot, vm.days, vm.tripsBase]
  );

  // A drag ends wherever the mouse is let go: one day is a click, more open Block dates.
  useEffect(() => {
    const finish = () => {
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!d || d.from === d.to) return;
      suppressClick.current = true;
      const row = vm.rows.find((r) => r.boatId === d.boatId);
      if (!row) return;
      const [a, b] = [Math.min(d.from, d.to), Math.max(d.from, d.to)];
      setBlock({ row, from: vm.days[a], to: vm.days[b] });
    };
    window.addEventListener("pointerup", finish);
    return () => window.removeEventListener("pointerup", finish);
  }, [vm.rows, vm.days]);

  const onCellDown = (e: React.PointerEvent, row: FleetCalendarRow, index: number) => {
    if (!vm.canBlock || e.pointerType !== "mouse" || e.button !== 0) return;
    e.preventDefault();
    dragRef.current = { boatId: row.boatId, from: index, to: index };
    setDrag(dragRef.current);
  };
  const onCellEnter = (row: FleetCalendarRow, index: number) => {
    const d = dragRef.current;
    if (!d || d.boatId !== row.boatId || d.to === index) return;
    dragRef.current = { ...d, to: index };
    setDrag(dragRef.current);
  };
  const onCellClick = (row: FleetCalendarRow, index: number) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    startTrip(row, index);
  };

  return (
    <>
      <div
        className={cn(
          "max-h-[calc(100svh-9rem)] overflow-auto overscroll-contain rounded-2xl transition-opacity",
          dim && "opacity-50"
        )}
      >
        <div
          role="group"
          aria-label="Boats by day"
          className="w-full select-none"
          style={{ minWidth: 152 + vm.days.length * 76 }}
        >
          <div
            aria-hidden
            className="sticky top-0 z-30 grid bg-glass-surface"
            style={{ gridTemplateColumns: `152px repeat(${vm.days.length}, minmax(76px, 1fr))` }}
          >
            <span className="sticky left-0 z-10 flex items-center bg-glass-surface px-3 py-2 text-xs font-semibold text-muted-foreground">
              Boat
            </span>
            {vm.days.map((day) => {
              const h = dayHeading(day, vm.today);
              return (
                <span
                  key={day}
                  className={cn(
                    "flex flex-col items-center justify-center py-2 text-[13px] font-semibold leading-tight",
                    day === vm.today && "text-primary-strong"
                  )}
                >
                  <span className={cn("text-[11px] font-medium", day === vm.today ? "text-primary-strong" : "text-muted-foreground")}>
                    {h.top}
                  </span>
                  {h.bottom}
                </span>
              );
            })}
          </div>
          {vm.rows.map((row) => (
            <BoatRow
              key={row.boatId}
              row={row}
              days={vm.days}
              dayWords={dayWords}
              today={vm.today}
              links={vm}
              drag={drag?.boatId === row.boatId ? drag : null}
              onCellDown={onCellDown}
              onCellEnter={onCellEnter}
              onCellClick={onCellClick}
            />
          ))}
        </div>
      </div>
      {block ? (
        <BlockDatesDialog
          key={`${block.row.boatId}-${block.from}-${block.to}`}
          boatId={block.row.boatId}
          boatName={block.row.name}
          timezone={block.row.timezone}
          initialFrom={block.from}
          initialTo={block.to}
          open
          onOpenChange={(open) => {
            if (!open) setBlock(null);
          }}
        />
      ) : null}
    </>
  );
}
