"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import FullCalendar from "@fullcalendar/react";
import type { DatesSetArg, EventClickArg, EventInput, EventSourceFuncArg } from "@fullcalendar/core";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import listPlugin from "@fullcalendar/list";
import { formatInTimeZone } from "date-fns-tz";
import { CalendarOff, CalendarSync, ChevronLeft, ChevronRight, Link2, Loader2 } from "lucide-react";

import { removeBoatBlockAction } from "@/features/availability/actions/blocks.actions";
import { BlockDatesDialog } from "@/features/availability/components/BlockDatesDialog";
import { formatBlockRange } from "@/features/availability/components/BoatBlocksList";
import { blockKindLabel } from "@/features/boats/boat-presentation";
import type { BoatBlockRow, BoatFeedLink, ExternalCalendarRow } from "@/features/boats/boat-calendar.types";
import { BoatCalendarSyncModal } from "@/features/boats/components/admin/BoatCalendarSyncModal";
import { SegmentedPills } from "@/shared/admin/filters";
import { Button } from "@/shared/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/components/ui/dialog";
import { startOfLocalDay } from "@/shared/domain/local-time";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";

type CalendarView = "dayGridMonth" | "timeGridWeek" | "listWeek";

/** What a clicked event is, from the admin calendar feed's extendedProps. */
type Picked =
  | { type: "booking"; title: string; start: Date; end: Date; tripId: string | null; status: string | null }
  | { type: "block"; title: string; start: Date; end: Date; blockId: string; kind: string | null }
  | { type: "external"; title: string; start: Date; end: Date };

const navBtnClass = "h-9 shrink-0 rounded-full border-0 px-3 text-sm font-medium";

const WALL_CLOCK = "yyyy-MM-dd'T'HH:mm:ss";

/**
 * One boat's calendar for staff: trips (completed ones too), holds, blocks
 * and imported events, on the boat's clock, from the admin calendar feed.
 * Block dates and calendar sync open from the toolbar; a block opens to be
 * removed, a trip to its page.
 *
 * FullCalendar can't convert to a named time zone without a plugin, so the
 * grid runs in UTC and each event's times are rewritten as the boat's wall
 * clock; the real instants ride along in extendedProps for the dialog.
 */
export function BoatCalendarView({
  boatId,
  boatName,
  timezone,
  blocks,
  externalCalendars,
  feed,
}: {
  boatId: string;
  boatName: string;
  timezone: string;
  /** The page's blocks: when they change (one removed in the list), the grid loads again. */
  blocks: BoatBlockRow[];
  externalCalendars: ExternalCalendarRow[];
  feed: BoatFeedLink;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [syncOpen, setSyncOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [view, setView] = useState<CalendarView>("dayGridMonth");
  const [title, setTitle] = useState("");
  const [removing, startRemove] = useTransition();
  const calendarRef = useRef<FullCalendar>(null);
  const firstLoad = useRef(true);

  // The page's data came back changed (a block added or removed, a calendar
  // connected, synced or removed): load the events again.
  useEffect(() => {
    if (firstLoad.current) {
      firstLoad.current = false;
      return;
    }
    calendarRef.current?.getApi().refetchEvents();
  }, [blocks, externalCalendars]);

  const loadEvents = useCallback(
    async (range: EventSourceFuncArg): Promise<EventInput[]> => {
      // The grid runs in UTC, so its range's UTC dates are the boat's dates.
      const params = new URLSearchParams({
        boatId,
        start: startOfLocalDay(range.start.toISOString().slice(0, 10), timezone).toISOString(),
        end: startOfLocalDay(range.end.toISOString().slice(0, 10), timezone).toISOString(),
      });
      const response = await fetch(`/api/admin/calendar-events?${params}`);
      if (!response.ok) throw new Error("Couldn't load the calendar.");
      const events = (await response.json()) as (EventInput & { start: string; end: string })[];
      return events.map((e) => ({
        ...e,
        start: formatInTimeZone(new Date(e.start), timezone, WALL_CLOCK),
        end: formatInTimeZone(new Date(e.end), timezone, WALL_CLOCK),
        extendedProps: { ...e.extendedProps, startsAt: e.start, endsAt: e.end },
      }));
    },
    [boatId, timezone]
  );

  const boatNow = useCallback(() => formatInTimeZone(new Date(), timezone, WALL_CLOCK), [timezone]);

  const syncing = externalCalendars.filter((c) => c.enabled);
  const syncProblem = syncing.some((c) => c.lastError);

  const changeView = useCallback((next: CalendarView) => {
    setView(next);
    calendarRef.current?.getApi().changeView(next);
  }, []);

  const onDatesSet = useCallback((arg: DatesSetArg) => {
    setTitle(arg.view.title);
    const type = arg.view.type;
    if (type === "dayGridMonth" || type === "timeGridWeek" || type === "listWeek") setView(type);
  }, []);

  const onEventClick = useCallback((info: EventClickArg) => {
    const props = info.event.extendedProps as Record<string, unknown>;
    // The real instants: the event's own times are the boat's wall clock read as UTC.
    if (typeof props.startsAt !== "string") return;
    const start = new Date(props.startsAt);
    const end = typeof props.endsAt === "string" ? new Date(props.endsAt) : start;
    const title = info.event.title;
    if (props.type === "block" && typeof props.blockId === "string") {
      setPicked({ type: "block", title, start, end, blockId: props.blockId, kind: (props.busyKind as string) ?? null });
    } else if (props.type === "booking") {
      setPicked({
        type: "booking",
        title,
        start,
        end,
        tripId: typeof props.tripId === "string" ? props.tripId : null,
        status: typeof props.bookingStatus === "string" ? props.bookingStatus : null,
      });
    } else {
      setPicked({ type: "external", title, start, end });
    }
  }, []);

  function removePicked() {
    if (picked?.type !== "block") return;
    const blockId = picked.blockId;
    startRemove(async () => {
      const result = await removeBoatBlockAction(blockId);
      if (result.success) {
        toast({ title: "Block removed" });
        setPicked(null);
        router.refresh();
      } else {
        toast({ title: "Couldn't remove the block", description: result.error, variant: "destructive" });
      }
    });
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">{title}</h2>

        <div className="flex flex-wrap items-center gap-2">
          {syncing.length > 0 ? (
            <span
              className={cn(
                "inline-flex items-center gap-1 text-xs",
                syncProblem ? "text-destructive" : "text-muted-foreground"
              )}
            >
              <Link2 className="size-3.5" />
              {syncProblem ? "Sync problem" : `${syncing.length} calendar${syncing.length === 1 ? "" : "s"} synced`}
            </span>
          ) : null}

          <SegmentedPills
            label="View"
            size="sm"
            options={[
              { value: "dayGridMonth" as CalendarView, label: "Month" },
              { value: "timeGridWeek" as CalendarView, label: "Week" },
              { value: "listWeek" as CalendarView, label: "List" },
            ]}
            value={view}
            onChange={changeView}
          />

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="glass"
              className={cn(navBtnClass, "w-9 px-0")}
              onClick={() => calendarRef.current?.getApi().prev()}
              aria-label="Previous"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button type="button" variant="glass" className={navBtnClass} onClick={() => calendarRef.current?.getApi().today()}>
              Today
            </Button>
            <Button
              type="button"
              variant="glass"
              className={cn(navBtnClass, "w-9 px-0")}
              onClick={() => calendarRef.current?.getApi().next()}
              aria-label="Next"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>

          <Button type="button" variant="glass" className={cn(navBtnClass, "gap-1.5")} onClick={() => setSyncOpen(true)}>
            <CalendarSync className="size-4" />
            Calendar sync
          </Button>
          <Button type="button" className="h-9 gap-1.5 rounded-full px-4 font-semibold" onClick={() => setBlockOpen(true)}>
            <CalendarOff className="size-4" />
            Block dates
          </Button>
        </div>
      </div>

      <div className={cn("admin-fc admin-fc-bare", "[&_.fc]:text-sm [&_.fc-event]:cursor-pointer")}>
        <FullCalendar
          ref={calendarRef}
          plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin, listPlugin]}
          timeZone="UTC"
          now={boatNow}
          headerToolbar={false}
          initialView="dayGridMonth"
          editable={false}
          selectable={false}
          dayMaxEvents
          weekends
          events={loadEvents}
          eventClick={onEventClick}
          datesSet={onDatesSet}
          eventDisplay="block"
          nowIndicator
          height="auto"
          views={{
            dayGridMonth: { fixedWeekCount: false, dayHeaderFormat: { weekday: "short" } },
            timeGridWeek: { dayHeaderFormat: { weekday: "short", month: "short", day: "numeric", omitCommas: true } },
            listWeek: { dayHeaderFormat: { weekday: "short", month: "short", day: "numeric", omitCommas: true } },
          }}
          slotLabelFormat={{ hour: "numeric", minute: "2-digit", meridiem: "short" }}
          eventTimeFormat={{ hour: "numeric", minute: "2-digit", meridiem: "short" }}
        />
      </div>

      <BoatCalendarSyncModal
        open={syncOpen}
        onOpenChange={setSyncOpen}
        boatId={boatId}
        calendars={externalCalendars}
        feed={feed}
      />

      <BlockDatesDialog
        boatId={boatId}
        boatName={boatName}
        timezone={timezone}
        open={blockOpen}
        onOpenChange={setBlockOpen}
      />

      <Dialog open={picked !== null} onOpenChange={(open) => !open && !removing && setPicked(null)}>
        <DialogContent className="rounded-2xl sm:max-w-md">
          {picked ? (
            <>
              <DialogHeader>
                <DialogTitle>
                  {picked.type === "block"
                    ? `${blockKindLabel(picked.kind ?? "BLOCK")} block`
                    : picked.type === "external"
                      ? "Booked elsewhere"
                      : picked.title}
                </DialogTitle>
                <DialogDescription>{formatBlockRange(picked.start, picked.end, timezone)}</DialogDescription>
              </DialogHeader>

              {picked.type === "external" ? (
                <p className="text-sm text-muted-foreground">
                  {picked.title}. Imported from a synced calendar: the boat can&apos;t be booked then. Change it in the
                  calendar it came from.
                </p>
              ) : null}

              {picked.type === "booking" ? (
                <div className="flex items-center justify-between gap-3">
                  {picked.status ? (
                    <span className="rounded-full bg-glass-strong px-2.5 py-0.5 text-xs font-medium text-foreground/80">
                      {picked.status}
                    </span>
                  ) : (
                    <span />
                  )}
                  {picked.tripId ? (
                    <Button asChild className="h-9 rounded-full px-4 font-semibold">
                      <Link href={`/admin/trips/${picked.tripId}`}>Open trip</Link>
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {picked.type === "block" ? (
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" className="rounded-full" onClick={() => setPicked(null)} disabled={removing}>
                    Keep it
                  </Button>
                  <Button variant="destructive" className="rounded-full px-5" onClick={removePicked} disabled={removing}>
                    {removing ? <Loader2 className="size-4 animate-spin" /> : "Remove block"}
                  </Button>
                </div>
              ) : null}
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
