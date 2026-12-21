"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BlockDatesDialog } from "@/features/availability/components/BlockDatesDialog";
import { ITEM_TEXT_TONES, ITEM_TONES } from "@/features/availability/components/CalendarKey";
import { BoatThumb } from "@/features/availability/components/FreeBoats";
import {
  dayHeading,
  isWeekend,
  layoutRow,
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
 * photo and name (opening the boat), then a column per day, split by
 * hairlines (weekends a shade darker, today gold), so an empty fortnight
 * reads as open water, not a wall of tiles. Trips are gold, holds dashed,
 * blocks hatched and imported events striped; one that clashes with an
 * imported calendar has a red ring. Click an empty day to start a trip
 * there; admins drag across a row to block days. In the broker portal boats
 * don't open and everything but their own trips is "Busy" (calendar-scope).
 * From md up: phones get the day list.
 */

/** The boat column's width and each day's narrowest, in px: most names fit on two lines. */
const NAME_COL = 240;
const DAY_COL = 76;
const COLUMNS = (days: number) => `${NAME_COL}px repeat(${days}, minmax(${DAY_COL}px, 1fr))`;

/** Where the grid's links go (FleetCalendarVM): the portal's trips, and whether boats open. */
type GridLinks = Pick<FleetCalendarVM, "tripsBase" | "opensBoats" | "startsTrips">;

/**
 * Where an item opens: a trip or hold its trip; a block or an import the
 * boat page's calendar, at the month of `day` (its first day on the grid),
 * for viewers who open boats. A broker's Busy opens nothing.
 */
export function itemHref(p: PlacedItem, day: LocalDate, links: GridLinks): string | null {
  if (p.item.kind === "trip" || p.item.kind === "hold") {
    return p.item.tripId ? `${links.tripsBase}/${p.item.tripId}` : null;
  }
  return links.opensBoats ? boatCalendarHref(p.item.boatId, day) : null;
}

function GridItemPill({
  placed,
  day,
  links,
}: {
  placed: PlacedItem;
  day: LocalDate;
  links: GridLinks;
}) {
  const href = itemHref(placed, day, links);
  const style: CSSProperties = {
    gridColumn: `${placed.first + 2} / span ${placed.span}`,
    gridRow: placed.lane + 1,
  };
  const className = cn(
    "relative z-10 m-1 flex min-w-0 flex-col justify-center overflow-hidden rounded-xl px-2 py-1 text-xs leading-tight transition-colors",
    ITEM_TONES[placed.item.kind],
    placed.item.clash && "ring-2 ring-destructive"
  );
  const body = (
    <>
      <span className={cn("truncate font-semibold", ITEM_TEXT_TONES[placed.item.kind])}>
        {placed.title}
      </span>
      {placed.sub ? (
        <span className="truncate text-xs text-muted-foreground">{placed.sub}</span>
      ) : null}
    </>
  );
  return href ? (
    <Link
      href={href}
      title={placed.label}
      aria-label={placed.label}
      className={className}
      style={style}
    >
      {body}
    </Link>
  ) : (
    <span title={placed.label} aria-label={placed.label} className={className} style={style}>
      {body}
    </span>
  );
}

/** A Find slot to start trips with, or null for the day's default 10 AM. */
interface GridSlot {
  startMinute: number;
  length: SlotLength;
  guests: number;
}

/** The row's first cell: the boat's photo and name, opening the boat for viewers who may. */
function BoatName({ row, lanes, opens }: { row: FleetCalendarRow; lanes: number; opens: boolean }) {
  const className =
    "group sticky left-0 z-20 flex min-w-0 items-center gap-3 border-r border-glass-border bg-glass-surface py-2 pr-3 pl-5";
  const style = { gridColumn: 1, gridRow: `1 / span ${lanes}` };
  const body = (
    <>
      <BoatThumb image={row.image} sizes="36px" className="size-9 rounded-xl" />
      <span className="min-w-0">
        <span
          className={cn(
            "line-clamp-2 text-sm font-semibold leading-tight",
            opens && "group-hover:text-primary-strong"
          )}
        >
          {row.name}
        </span>
        {row.model ? (
          <span className="block truncate text-xs text-muted-foreground">{row.model}</span>
        ) : null}
      </span>
    </>
  );
  return opens ? (
    <Link href={`/admin/boats/${row.boatId}`} title={row.name} className={className} style={style}>
      {body}
    </Link>
  ) : (
    <div title={row.name} className={className} style={style}>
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
  const dragged =
    drag?.boatId === row.boatId
      ? [Math.min(drag.from, drag.to), Math.max(drag.from, drag.to)]
      : null;
  return (
    <div
      className="grid border-t border-glass-border"
      style={{
        gridTemplateColumns: COLUMNS(days.length),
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
            aria-label={
              links.startsTrips
                ? `New trip, ${row.name}, ${dayWords[index]}`
                : `${row.name}, ${dayWords[index]}`
            }
            title={links.startsTrips ? `New trip on ${row.name}` : undefined}
            onPointerDown={(e) => onCellDown(e, row, index)}
            onPointerEnter={() => onCellEnter(row, index)}
            onClick={() => onCellClick(row, index)}
            className={cn(
              // A hairline between days (the first day sits against the name column's).
              "transition-colors hover:bg-glass-strong focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
              index > 0 && "border-l border-glass-border",
              day === today ? "bg-primary/10" : isWeekend(day) && "bg-glass-inset/60",
              inDrag && "bg-primary/25 ring-1 ring-inset ring-primary/60"
            )}
            style={{ gridColumn: index + 2, gridRow: `1 / span ${lanes}` }}
          />
        );
      })}
      {placed.map((p) => (
        <GridItemPill
          key={`${p.item.kind}-${p.item.id}`}
          placed={p}
          day={days[p.first]}
          links={links}
        />
      ))}
    </div>
  );
}

export function FleetGrid({
  vm,
  slot,
  dim,
  fill = false,
}: {
  vm: FleetCalendarVM;
  /** Find's slot: new trips start at its time, length and group. */
  slot: GridSlot | null;
  /** The next range or filter is loading. */
  dim: boolean;
  /**
   * Take the height it's given (the page's rest) and scroll inside it. Else
   * it's at most a screen tall, under Find's answer.
   */
  fill?: boolean;
}) {
  const router = useRouter();
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [block, setBlock] = useState<{
    row: FleetCalendarRow;
    from: LocalDate;
    to: LocalDate;
  } | null>(null);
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
    // A role that doesn't start trips (Finance) only looks: the composer would refuse it.
    if (vm.startsTrips) startTrip(row, index);
  };

  return (
    <>
      <div
        className={cn(
          "overflow-auto overscroll-contain transition-opacity",
          fill ? "min-h-0 flex-1" : "max-h-[calc(100svh-var(--top-bar-h,73px)-3rem)]",
          dim && "opacity-50"
        )}
      >
        <div
          role="group"
          aria-label="Boats by day"
          className="w-full select-none"
          style={{ minWidth: NAME_COL + vm.days.length * DAY_COL }}
        >
          <div
            aria-hidden
            className="sticky top-0 z-30 grid border-t border-glass-border bg-glass-surface"
            style={{ gridTemplateColumns: COLUMNS(vm.days.length) }}
          >
            <span className="sticky left-0 z-10 flex items-center border-r border-glass-border bg-glass-surface py-2 pr-3 pl-5 text-xs font-medium text-muted-foreground">
              Boat
            </span>
            {vm.days.map((day, index) => {
              const h = dayHeading(day, vm.today);
              return (
                <span
                  key={day}
                  className={cn(
                    "flex flex-col items-center justify-center py-2 text-[13px] font-semibold leading-tight",
                    index > 0 && "border-l border-glass-border",
                    day === vm.today && "bg-primary/10 text-primary-strong"
                  )}
                >
                  <span
                    className={cn(
                      "text-xs font-medium",
                      day === vm.today ? "text-primary-strong" : "text-muted-foreground"
                    )}
                  >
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
          onOpenChange={(open) => {
            if (!open) setBlock(null);
          }}
        />
      ) : null}
    </>
  );
}
