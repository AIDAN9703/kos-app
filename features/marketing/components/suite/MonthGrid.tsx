"use client";

import { useState, type DragEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import { Mail, Plus } from "lucide-react";
import { keyDatesByDay } from "@/features/marketing/domain/key-dates";
import type { MarketingCalendar, SocialPost } from "@/features/marketing/marketing.types";
import { offerGroup, OFFERS_PATH } from "@/features/offers/components/admin/offer-words";
import { monthOf, type LocalDate } from "@/shared/domain/local-time";
import { monthName, monthWords } from "@/shared/domain/when-words";
import { cn } from "@/shared/lib/utils/general-utils";
import { ChannelIcons } from "../posts/ChannelIcons";
import { dayLabel, markWords, monthWeeks, type CalendarDay, type OfferMark } from "./calendar-grid";
import {
  canMove,
  itemLabel,
  itemLine,
  itemLook,
  itemName,
  type CalendarItem,
} from "./calendar-items";
import { blockClass, LOOK_FILL } from "./calendar-key";
import { CAMPAIGNS_PATH } from "./suite-words";
import { useDayDrag } from "./use-day-drag";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Campaigns and posts a day shows before "+2 more". */
const BLOCKS = 3;

/** What each arrow adds to the day. */
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

const dayId = (day: LocalDate) => `calendar-${day}`;

/** Puts the keyboard back on a day, once the dialog it opened has closed. */
export function focusDay(day: LocalDate) {
  document.getElementById(dayId(day))?.focus();
}

/** What a block needs from the calendar around it. */
interface Blocks {
  today: LocalDate;
  onOpenPost: (post: SocialPost) => void;
  onDragStart: (e: DragEvent, item: CalendarItem) => void;
}

/**
 * The month: campaigns and social posts as blocks on their day, and a line on the days an offer
 * starts or ends. A press on any of them opens it, and anywhere else on a day opens the day. The
 * mouse can drag a draft or an unpublished post to another day; without one, the day's dialog has
 * Reschedule, and a post its date. One day is a tab stop, and the arrows move between them. On a
 * phone a day has a dot for each color its blocks would be, and its key dates are in the list.
 */
export function MonthGrid({
  calendar,
  now,
  today,
  onOpen,
  onOpenPost,
  onMove,
}: {
  calendar: MarketingCalendar;
  now: Date;
  today: LocalDate;
  onOpen: (day: LocalDate) => void;
  onOpenPost: (post: SocialPost) => void;
  onMove: (item: CalendarItem, day: LocalDate) => void;
}) {
  const { month } = calendar;
  const weeks = monthWeeks(calendar);
  const days = weeks.flat().map((d) => d.day);
  const keyDates = keyDatesByDay(days);
  const [last, setLast] = useState<LocalDate | null>(null);
  const drag = useDayDrag(today, onMove);
  const tabStop =
    last !== null && days.includes(last) ? last : monthOf(today) === month ? today : `${month}-01`;

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const cell = (e.target as HTMLElement).closest<HTMLElement>("[data-day]");
    const at = days.indexOf(cell?.dataset.day ?? "");
    if (at === -1 || e.ctrlKey || e.metaKey || e.altKey) return;
    const column = at % 7;
    const step = e.key === "Home" ? -column : e.key === "End" ? 6 - column : (STEPS[e.key] ?? null);
    if (step === null) return;
    e.preventDefault();
    const to = days[at + step];
    if (to) focusDay(to);
  }

  return (
    <div
      role="grid"
      aria-label={monthWords(month)}
      onKeyDown={onKeyDown}
      {...drag.grid}
      className="border-b border-glass-border md:border-b-0"
    >
      <div role="row" className="grid grid-cols-7 border-t border-glass-border bg-glass-inset">
        {WEEKDAYS.map((weekday) => (
          <span
            key={weekday}
            role="columnheader"
            aria-label={weekday}
            className="border-glass-border px-2.5 py-2 text-xs font-medium text-muted-foreground not-first:border-l max-md:border-l-0! max-md:px-0 max-md:text-center"
          >
            {weekday.slice(0, 3)}
          </span>
        ))}
      </div>
      {weeks.map((week) => (
        <div key={week[0].day} role="row" className="grid grid-cols-7 border-t border-glass-border">
          {week.map((d, column) => (
            <DayCell
              key={d.day}
              day={d}
              label={dayLabel(d, { now, today })}
              // What starts that day comes first: the line is cut at its end.
              keyDates={(keyDates.get(d.day) ?? []).map((k) => k.name).toReversed()}
              // The days of another month start with its name: "Nov 29", "Jan 1".
              namesMonth={!d.inMonth && (column === 0 || d.day.endsWith("-01"))}
              tabStop={d.day === tabStop}
              draggedOver={d.day === drag.over}
              onFocus={() => setLast(d.day)}
              onOpen={() => onOpen(d.day)}
              blocks={{ today, onOpenPost, onDragStart: drag.pickUp }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function DayCell({
  day: { day, inMonth, items, marks },
  label,
  keyDates,
  namesMonth,
  tabStop,
  draggedOver,
  onFocus,
  onOpen,
  blocks,
}: {
  day: CalendarDay;
  label: string;
  /** "Presidents' Day" */
  keyDates: string[];
  namesMonth: boolean;
  tabStop: boolean;
  /** Something that may go here is held over it. */
  draggedOver: boolean;
  onFocus: () => void;
  onOpen: () => void;
  blocks: Blocks;
}) {
  const { today } = blocks;
  const isToday = day === today;
  const past = day < today;
  return (
    <div
      role="gridcell"
      data-day={day}
      className={cn(
        "relative flex min-h-14 min-w-0 flex-col border-glass-border p-1 not-first:border-l md:min-h-30 md:p-1.5",
        isToday ? "bg-primary/10" : !inMonth && "bg-background/25",
        draggedOver && "bg-foreground/10 ring-2 ring-foreground/60 ring-inset"
      )}
    >
      {/* All of the day is the button; what's on it lies over it, and takes its own press. */}
      <button
        type="button"
        id={dayId(day)}
        aria-label={[label, ...keyDates].join("; ")}
        aria-current={isToday ? "date" : undefined}
        tabIndex={tabStop ? 0 : -1}
        onFocus={onFocus}
        onClick={onOpen}
        className="peer absolute inset-0 transition-colors outline-none hover:bg-glass-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      />
      <span
        className={cn(
          "pointer-events-none relative flex h-6 shrink-0 items-center gap-1.5 text-[13px] font-semibold tabular-nums peer-hover:[&_svg]:opacity-100 peer-focus-visible:[&_svg]:opacity-100 max-md:justify-center md:px-1",
          isToday
            ? "text-primary-strong"
            : !inMonth
              ? "font-medium text-muted-foreground/60"
              : past && "text-muted-foreground"
        )}
      >
        <span>
          {namesMonth ? (
            <span className="max-md:hidden">{`${monthName(day.slice(0, 7)).slice(0, 3)} `}</span>
          ) : null}
          {Number(day.slice(8))}
        </span>
        {isToday ? <span className="text-xs font-medium max-md:hidden">Today</span> : null}
        <Plus
          aria-hidden
          className="ml-auto size-6 rounded-full bg-glass-strong p-1 text-foreground opacity-0 transition-opacity max-md:hidden"
        />
      </span>
      {keyDates.length > 0 ? (
        <span
          // The day's button says it.
          aria-hidden
          className={cn(
            "pointer-events-none relative truncate px-1 text-xs text-muted-foreground max-md:hidden",
            inMonth ? null : "opacity-60"
          )}
        >
          {keyDates.join(" · ")}
        </span>
      ) : null}
      {items.length > 0 ? (
        // A press between its items, or on a phone's dots, is a press on the day behind them.
        <div className={cn("pointer-events-none relative", inMonth ? null : "opacity-60")}>
          <span aria-hidden className="mt-0.5 mb-1.5 flex justify-center gap-1 md:hidden">
            {[...new Set(items.map((item) => itemLook(item, today)))].map((look) => (
              <span key={look} className={cn("size-2 rounded-full", LOOK_FILL[look])} />
            ))}
          </span>
          <span className="mt-1 flex flex-col gap-1 max-md:hidden">
            {items.slice(0, BLOCKS).map((item) => (
              <Block key={item.of.id} item={item} {...blocks} />
            ))}
          </span>
        </div>
      ) : null}
      {items.length > BLOCKS ? (
        <span className="pointer-events-none relative mt-1 px-1 text-xs font-medium text-muted-foreground max-md:hidden">
          {`+${items.length - BLOCKS} more`}
        </span>
      ) : null}
      {marks.length > 0 ? (
        <span
          className={cn(
            "relative mt-auto flex flex-col pt-1 max-md:hidden",
            inMonth ? null : "opacity-60"
          )}
        >
          {marks.map((mark) => (
            <Mark key={mark.offer.id} mark={mark} />
          ))}
        </span>
      ) : null}
    </div>
  );
}

/** A campaign or a post on its day, in its status's color: its name, then its time and what it is. */
function Block({ item, today, onOpenPost, onDragStart }: { item: CalendarItem } & Blocks) {
  const line = itemLine(item, today);
  const look = itemLook(item, today);
  const block = {
    title: itemName(item),
    "aria-label": itemLabel(item, today),
    draggable: canMove(item),
    onDragStart: (e: DragEvent) => onDragStart(e, item),
    className: cn(
      "pointer-events-auto block w-full min-w-0 rounded-lg px-2 py-1.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
      blockClass(look)
    ),
    children: (
      <>
        <span
          className={cn(
            "text-[13px] leading-snug font-semibold",
            item.kind === "post" ? "block truncate" : "line-clamp-2 wrap-anywhere"
          )}
        >
          {itemName(item)}
        </span>
        <span className="mt-0.5 flex min-h-4 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
          {line ? (
            <span className={cn(look === "ATTENTION" && "font-medium text-warning")}>{line}</span>
          ) : null}
          {item.kind === "post" ? (
            <ChannelIcons channels={item.of.channels} className="ml-auto" />
          ) : (
            <Mail aria-hidden className="ml-auto size-3 shrink-0" />
          )}
        </span>
      </>
    ),
  };
  return item.kind === "post" ? (
    <button type="button" onClick={() => onOpenPost(item.of)} {...block} />
  ) : (
    <Link href={`${CAMPAIGNS_PATH}/${item.of.id}`} {...block} />
  );
}

/** "HOLIDAY starts": gold, or muted once the offer has stopped. A long code is cut, never the word. */
function Mark({ mark: { offer, what } }: { mark: OfferMark }) {
  return (
    <Link
      href={`${OFFERS_PATH}/${offer.id}`}
      title={`${markWords({ offer, what })}: ${offer.discount}`}
      draggable={false}
      className={cn(
        "flex gap-1 rounded-md px-1 py-0.5 text-xs font-medium transition-colors outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring",
        offerGroup(offer.status) === "over" ? "text-muted-foreground" : "text-primary-strong"
      )}
    >
      <span className="truncate">{offer.code}</span>
      <span className="shrink-0">{what}</span>
    </Link>
  );
}
