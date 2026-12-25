"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { removeBoatBlockAction } from "@/features/availability/actions/blocks.actions";
import {
  BlockDatesDialog,
  type BlockDoor,
} from "@/features/availability/components/BlockDatesDialog";
import {
  CalendarLegend,
  ITEM_TEXT_TONES,
  ITEM_TONES,
} from "@/features/availability/components/CalendarKey";
import { gridTitle, shiftGrid, type GridItem } from "@/features/availability/domain/fleet-calendar";
import type { BoatFeedLink, ExternalCalendarRow } from "@/features/boats/boat-calendar.types";
import {
  boatMonthWeeks,
  formatBlockRange,
  type MonthCell,
  type MonthCellItem,
} from "@/features/boats/domain/boat-month";
import { monthParam } from "@/features/boats/domain/boat-page";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import type { LocalDate } from "@/shared/domain/local-time";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { cn } from "@/shared/lib/utils/general-utils";
import { ConnectedCalendars, type CalendarImportDoors } from "./ConnectedCalendars";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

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
 * with its trips (gold), holds (dashed), blocks (hatched) and imported
 * events (striped), in the Calendar's colors (CalendarKey). Click a free day, or drag across days, to block them
 * (BlockDatesDialog); a trip opens its page, a block opens to be lifted.
 * Under it, the calendars it's connected to and its export feed; when the
 * panel is wide (64rem: the owner's Calendar tab, or the staff page in one
 * column) they move into a column beside the month, so the days keep a
 * calendar's shape instead of stretching into flat bars.
 *
 * `title={null}` is for a page whose tab already says Calendar: the month
 * becomes the panel's title. `readOnly` (an admin's "Open as owner") shows
 * the month as it is, with nothing to block, lift or connect.
 */
export function BoatCalendarPanel({
  boatId,
  boatName,
  timezone,
  days,
  items,
  today,
  canBlock: mayBlock,
  calendars,
  feed,
  doors: given,
  title = "Calendar",
  readOnly = false,
  legendLabels,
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
  title?: string | null;
  readOnly?: boolean;
  /** The key's words for this reader (the owner's "Booked" for a trip). */
  legendLabels?: Partial<Record<GridItem["kind"], string>>;
}) {
  const doors = given ?? staffDoors(boatId);
  const canBlock = mayBlock && !readOnly;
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
  const monthName = gridTitle(days, "month");
  const hint = readOnly
    ? "Read-only: nothing to block or connect here."
    : canBlock
      ? "Click or drag days to block them."
      : null;
  // A hairline grid, as the fleet Calendar draws its days: no boxes in boxes. Only a day with
  // something on it (a trip, a hold, a block, an import) is filled, in its kind's tone.
  const grid = (
    <div className="flex flex-col gap-1 select-none">
      <div className="grid grid-cols-7">
        {WEEKDAYS.map((w) => (
          <span
            key={w}
            className="px-1.5 pb-0.5 text-xs font-semibold text-muted-foreground sm:px-2"
          >
            {w}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 overflow-hidden rounded-xl border-t border-l border-glass-border">
        {weeks.flat().map((cell, i) =>
          cell === null ? (
            <span
              key={`blank-${i}`}
              aria-hidden
              className="border-r border-b border-glass-border"
            />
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
                "flex min-h-11 min-w-0 flex-col items-start justify-between gap-0.5 border-r border-b border-glass-border px-1.5 py-1.5 text-left text-[13px] font-semibold leading-tight text-foreground transition-colors hover:bg-glass-inset sm:min-h-[58px] sm:px-2 @5xl/cal:aspect-[4/3]",
                cell.past && "text-muted-foreground",
                cell.today && "bg-glass-inset",
                cell.top && ITEM_TONES[cell.top.kind],
                dragged &&
                  indexOf(cell) >= dragged[0] &&
                  indexOf(cell) <= dragged[1] &&
                  "bg-primary/25 ring-1 ring-inset ring-primary/60"
              )}
            >
              <span>{cell.day}</span>
              {cell.top ? (
                <small
                  className={cn(
                    "hidden w-full truncate text-xs font-semibold sm:block",
                    ITEM_TEXT_TONES[cell.top.kind]
                  )}
                >
                  {cell.top.text}
                </small>
              ) : cell.today ? (
                <small className="hidden text-xs font-semibold text-muted-foreground sm:block">
                  Today
                </small>
              ) : null}
            </button>
          )
        )}
      </div>
    </div>
  );
  const imports = (
    <ConnectedCalendars
      boatId={boatId}
      calendars={calendars}
      feed={feed}
      doors={doors.imports}
      readOnly={readOnly}
    />
  );
  // Beside the month, the list's hairline and space above it go: the column starts level with
  // the weekdays instead of under a rule with nothing over it.
  const side = "min-w-0 @5xl/cal:*:border-t-0 @5xl/cal:*:pt-0";

  return (
    <GlassPanel
      title={title ?? monthName}
      aside={
        <div className="flex items-center gap-1">
          <MonthLink href={doors.monthHref(shiftGrid(month, "month", -1))} label="Previous month">
            <ChevronLeft className="size-4" />
          </MonthLink>
          {title ? (
            <span className="min-w-28 text-center text-sm font-medium text-foreground">
              {monthName}
            </span>
          ) : null}
          <MonthLink href={doors.monthHref(shiftGrid(month, "month", 1))} label="Next month">
            <ChevronRight className="size-4" />
          </MonthLink>
        </div>
      }
    >
      {/* Wide: the month, then the connected calendars in a 20rem column beside it. */}
      <div className="@container/cal">
        <div className="flex flex-col gap-4 @5xl/cal:grid @5xl/cal:grid-cols-[minmax(0,1fr)_20rem] @5xl/cal:items-start @5xl/cal:gap-x-10">
          <div className="flex flex-col gap-4">
            {grid}
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
              <CalendarLegend labels={legendLabels} />
              {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
            </div>
          </div>
          <div className={side}>{imports}</div>
        </div>
      </div>

      {blocking ? (
        <BlockDatesDialog
          boatId={boatId}
          boatName={boatName}
          timezone={timezone}
          onOpenChange={(open) => {
            if (!open) setBlocking(null);
          }}
          initialFrom={blocking.from}
          initialTo={blocking.to}
          door={doors.block}
        />
      ) : null}
      <PickedDialog
        item={picked}
        timezone={timezone}
        // The owner's portal passes its own doors; staff read the team's clock.
        zone={given ? "always" : "away"}
        removeBlock={readOnly ? null : doors.removeBlock}
        onClose={() => setPicked(null)}
      />
    </GlassPanel>
  );
}

function MonthLink({
  href,
  label,
  children,
}: {
  href: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Button asChild variant="glass" size="icon-round">
      <Link href={href} scroll={false} aria-label={label}>
        {children}
      </Link>
    </Button>
  );
}

/**
 * A block opens to be lifted; a hold or an imported event says what it is.
 * Without `removeBlock` (read-only) a block only says when it is.
 */
function PickedDialog({
  item,
  timezone,
  zone,
  removeBlock,
  onClose,
}: {
  item: MonthCellItem | null;
  timezone: string;
  zone: "always" | "away";
  removeBlock: BoatCalendarDoors["removeBlock"] | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [removing, start] = useTransition();

  function remove() {
    if (item?.kind !== "block" || !removeBlock) return;
    const id = item.id;
    start(async () => {
      const result = await removeBlock(id);
      if (result.success) {
        toast({ title: "Block removed" });
        onClose();
        router.refresh();
      } else {
        toast({
          title: "Couldn't remove the block",
          description: result.error,
          variant: "destructive",
        });
      }
    });
  }

  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && !removing && onClose()}>
      <DialogContent className="sm:max-w-md">
        {item ? (
          <>
            <DialogHeader>
              <DialogTitle>{item.kind === "import" ? "Booked elsewhere" : item.text}</DialogTitle>
              <DialogDescription>
                {formatBlockRange(item.startsAt, item.endsAt, timezone, zone)}
              </DialogDescription>
            </DialogHeader>
            {item.kind === "import" ? (
              <p className="text-sm text-muted-foreground">
                {item.text}, from a connected calendar: the boat can&apos;t be booked then. Change
                it in the calendar it came from.
              </p>
            ) : null}
            {item.kind === "hold" ? (
              <p className="text-sm text-muted-foreground">
                The date is held for a trip still being decided.
              </p>
            ) : null}
            {item.kind === "block" && removeBlock ? (
              <DialogFooter className="gap-2">
                <Button variant="glass" size="pill" onClick={onClose} disabled={removing}>
                  Keep it
                </Button>
                <Button variant="destructive" size="pill" onClick={remove} disabled={removing}>
                  {removing ? <Loader2 className="size-4 animate-spin" /> : "Remove block"}
                </Button>
              </DialogFooter>
            ) : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
