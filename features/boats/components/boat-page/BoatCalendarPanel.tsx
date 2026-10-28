"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { removeBoatBlockAction } from "@/features/availability/actions/blocks.actions";
import { BlockDatesDialog, type BlockDoor } from "@/features/availability/components/BlockDatesDialog";
import { gridTitle, shiftGrid, type GridItem } from "@/features/availability/domain/fleet-calendar";
import type { BoatFeedLink, ExternalCalendarRow } from "@/features/boats/boat-calendar.types";
import { boatMonthWeeks, formatBlockRange, type MonthCell, type MonthCellItem } from "@/features/boats/domain/boat-month";
import { monthParam } from "@/features/boats/domain/boat-page";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/components/ui/dialog";
import type { LocalDate } from "@/shared/domain/local-time";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { cn } from "@/shared/lib/utils/general-utils";
import { ConnectedCalendars, type CalendarImportDoors } from "./ConnectedCalendars";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HATCH = "[background-image:repeating-linear-gradient(135deg,var(--glass-strong)_0_5px,transparent_5px_11px)]";

const CELL: Record<MonthCellItem["kind"], string> = {
  trip: "bg-primary text-primary-foreground shadow-[0_10px_24px_-14px_var(--primary)] hover:bg-primary",
  hold: "border-[1.5px] border-dashed border-primary/70 bg-primary/10",
  block: HATCH,
  import: HATCH,
};

/**
 * What the panel calls and where it links: staff's by default; the owner
 * portal passes its own doors and links (PORTALS 4.2).
 */
export interface BoatCalendarDoors {
  /** Where a trip or held day opens; null opens it in the dialog instead. */
  tripHref: (item: MonthCellItem) => string | null;
  monthHref: (month: LocalDate) => string;
  removeBlock: (blockId: string) => Promise<ActionResponse<unknown>>;
  block?: BlockDoor;
  imports?: CalendarImportDoors;
}

const staffDoors = (boatId: string): BoatCalendarDoors => ({
  tripHref: (item) => (item.tripId ? `/admin/trips/${item.tripId}` : null),
  monthHref: (month) => `/admin/boats/${boatId}?month=${monthParam(month)}`,
  removeBlock: removeBoatBlockAction,
});

/**
 * The boat page's Calendar (PORTALS 9.8): the month on the boat's clock,
 * with its trips (gold), holds (dashed) and blocks and imported events
 * (hatched). Click a free day, or drag across days, to block them
 * (BlockDatesDialog); a trip opens its page, a block opens to be lifted.
 * Under it, the calendars it's connected to and its export feed.
 */
export function BoatCalendarPanel({
  boatId,
  boatName,
  timezone,
  days,
  items,
  today,
  canBlock,
  calendars,
  feed,
  doors: given,
  className,
}: {
  boatId: string;
  boatName: string;
  timezone: string;
  /** Every day of the month shown. */
  days: LocalDate[];
  items: GridItem[];
  today: LocalDate;
  canBlock: boolean;
  calendars: ExternalCalendarRow[];
  feed: BoatFeedLink | null;
  doors?: BoatCalendarDoors;
  className?: string;
}) {
  const doors = given ?? staffDoors(boatId);
  const router = useRouter();
  const weeks = boatMonthWeeks(days, items, timezone, today);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const dragRef = useRef<{ from: number; to: number } | null>(null);
  const suppressClick = useRef(false);
  const [blocking, setBlocking] = useState<{ from: LocalDate; to: LocalDate } | null>(null);
  const [picked, setPicked] = useState<MonthCellItem | null>(null);

  // A drag ends wherever the mouse is let go: one day is a click, more open Block dates.
  useEffect(() => {
    const finish = () => {
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!d || d.from === d.to) return;
      // The click that may follow this pointerup is the drag's, not a day's. Let
      // go over another day and no button gets that click, so the flag clears
      // itself instead of eating the next real one.
      suppressClick.current = true;
      window.setTimeout(() => {
        suppressClick.current = false;
      }, 0);
      setBlocking({ from: days[Math.min(d.from, d.to)], to: days[Math.max(d.from, d.to)] });
    };
    window.addEventListener("pointerup", finish);
    return () => window.removeEventListener("pointerup", finish);
  }, [days]);

  const indexOf = (cell: MonthCell) => days.indexOf(cell.date);
  const onDown = (e: React.PointerEvent, cell: MonthCell) => {
    if (!canBlock || cell.past || e.pointerType !== "mouse" || e.button !== 0) return;
    e.preventDefault();
    dragRef.current = { from: indexOf(cell), to: indexOf(cell) };
    setDrag(dragRef.current);
  };
  const onEnter = (cell: MonthCell) => {
    const d = dragRef.current;
    if (!d || cell.past) return;
    dragRef.current = { ...d, to: indexOf(cell) };
    setDrag(dragRef.current);
  };
  const onClick = (cell: MonthCell) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    const top = cell.top;
    const href = top ? doors.tripHref(top) : null;
    if (href) router.push(href);
    else if (top) setPicked(top);
    else if (canBlock && !cell.past) setBlocking({ from: cell.date, to: cell.date });
  };
  const dragged = drag ? [Math.min(drag.from, drag.to), Math.max(drag.from, drag.to)] : null;
  const month = days[0];

  return (
    <GlassPanel
      title="Calendar"
      className={className}
      aside={
        <div className="flex items-center gap-1">
          <MonthLink href={doors.monthHref(shiftGrid(month, "month", -1))} label="Previous month">
            <ChevronLeft className="size-4" />
          </MonthLink>
          <span className="min-w-28 text-center text-sm font-medium text-foreground">{gridTitle(days, "month")}</span>
          <MonthLink href={doors.monthHref(shiftGrid(month, "month", 1))} label="Next month">
            <ChevronRight className="size-4" />
          </MonthLink>
        </div>
      }
    >
      <div className="grid grid-cols-7 gap-1 select-none sm:gap-1.5">
        {WEEKDAYS.map((w) => (
          <span key={w} className="px-1 pb-0.5 text-xs font-semibold text-muted-foreground sm:px-2">
            {w}
          </span>
        ))}
        {weeks.flat().map((cell, i) =>
          cell === null ? (
            <span key={`blank-${i}`} aria-hidden />
          ) : (
            <button
              key={cell.date}
              type="button"
              aria-label={`${cell.date}${cell.label ? `: ${cell.label}` : cell.past || !canBlock ? "" : ", free: block it"}`}
              title={cell.label || undefined}
              onPointerDown={(e) => onDown(e, cell)}
              onPointerEnter={() => onEnter(cell)}
              onClick={() => onClick(cell)}
              disabled={cell.past && !cell.top}
              className={cn(
                "flex min-h-11 min-w-0 flex-col items-start justify-between gap-0.5 rounded-xl border border-transparent bg-glass-inset px-1.5 py-1.5 text-left text-[13px] font-semibold leading-tight text-foreground transition-colors hover:bg-glass-strong sm:min-h-[58px] sm:rounded-[14px] sm:px-2",
                cell.past && "bg-glass-inset/50 text-muted-foreground",
                cell.today && "border-foreground/50",
                cell.top && CELL[cell.top.kind],
                dragged && indexOf(cell) >= dragged[0] && indexOf(cell) <= dragged[1] && "bg-primary/25 ring-1 ring-inset ring-primary/60"
              )}
            >
              <span>{cell.day}</span>
              {cell.top ? (
                <small className={cn("hidden w-full truncate text-[10.5px] font-semibold sm:block", cell.top.kind === "hold" && "text-primary")}>
                  {cell.top.text}
                </small>
              ) : cell.today ? (
                <small className="hidden text-[10.5px] font-semibold text-muted-foreground sm:block">Today</small>
              ) : null}
            </button>
          )
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        <Legend swatch="bg-primary">Trip</Legend>
        <Legend swatch="border-[1.5px] border-dashed border-primary/70 bg-primary/10">Held</Legend>
        <Legend swatch={cn("bg-glass-inset", HATCH)}>Blocked or booked elsewhere</Legend>
        {canBlock ? <span className="sm:ml-auto">Click or drag days to block them</span> : null}
      </div>

      <ConnectedCalendars boatId={boatId} calendars={calendars} feed={feed} doors={doors.imports} />

      {blocking ? (
        <BlockDatesDialog
          boatId={boatId}
          boatName={boatName}
          timezone={timezone}
          open
          onOpenChange={(open) => {
            if (!open) setBlocking(null);
          }}
          initialFrom={blocking.from}
          initialTo={blocking.to}
          door={doors.block}
        />
      ) : null}
      <PickedDialog item={picked} timezone={timezone} removeBlock={doors.removeBlock} onClose={() => setPicked(null)} />
    </GlassPanel>
  );
}

function MonthLink({ href, label, children }: { href: string; label: string; children: React.ReactNode }) {
  return (
    <Button asChild variant="glass" size="sm" className="size-8 rounded-full p-0">
      <Link href={href} scroll={false} aria-label={label}>
        {children}
      </Link>
    </Button>
  );
}

function Legend({ swatch, children }: { swatch: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("inline-block size-3.5 rounded-[5px]", swatch)} />
      {children}
    </span>
  );
}

/** A block opens to be lifted; a hold or an imported event says what it is. */
function PickedDialog({
  item,
  timezone,
  removeBlock,
  onClose,
}: {
  item: MonthCellItem | null;
  timezone: string;
  removeBlock: BoatCalendarDoors["removeBlock"];
  onClose: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [removing, start] = useTransition();

  function remove() {
    if (item?.kind !== "block") return;
    const id = item.id;
    start(async () => {
      const result = await removeBlock(id);
      if (result.success) {
        toast({ title: "Block removed" });
        onClose();
        router.refresh();
      } else {
        toast({ title: "Couldn't remove the block", description: result.error, variant: "destructive" });
      }
    });
  }

  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && !removing && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        {item ? (
          <>
            <DialogHeader>
              <DialogTitle>{item.kind === "import" ? "Booked elsewhere" : item.text}</DialogTitle>
              <DialogDescription>{formatBlockRange(item.startsAt, item.endsAt, timezone)}</DialogDescription>
            </DialogHeader>
            {item.kind === "import" ? (
              <p className="text-sm text-muted-foreground">
                {item.text}, from a connected calendar: the boat can&apos;t be booked then. Change it in the calendar it came
                from.
              </p>
            ) : null}
            {item.kind === "hold" ? (
              <p className="text-sm text-muted-foreground">The date is held for a trip still being decided.</p>
            ) : null}
            {item.kind === "block" ? (
              <div className="flex justify-end gap-2">
                <Button variant="ghost" className="rounded-full" onClick={onClose} disabled={removing}>
                  Keep it
                </Button>
                <Button variant="destructive" className="rounded-full px-5" onClick={remove} disabled={removing}>
                  {removing ? <Loader2 className="size-4 animate-spin" /> : "Remove block"}
                </Button>
              </div>
            ) : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
