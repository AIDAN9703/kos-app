"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import type { CalendarCampaign, MarketingCalendar } from "@/features/marketing/marketing.types";
import { monthOf, TEAM_TIMEZONE, type LocalDate } from "@/shared/domain/local-time";
import { monthName, monthWords, timeWords } from "@/shared/domain/when-words";
import { cn } from "@/shared/lib/utils/general-utils";
import { plural } from "@/shared/lib/utils/plural";
import { dayLabel, monthWeeks, type CalendarDay } from "./calendar-grid";
import { STATUS_BLOCK, STATUS_BLOCK_HOVER, STATUS_FILL } from "./calendar-key";
import { OfferRoom, OfferStrips } from "./OfferStrips";
import { campaignFact, CAMPAIGNS_PATH } from "./suite-words";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Campaigns a day shows before "+2 more". */
const BLOCKS = 2;

/** What each arrow adds to the day. */
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

const dayId = (day: LocalDate) => `calendar-${day}`;

/** Puts the keyboard back on a day, once the dialog it opened has closed. */
export function focusDay(day: LocalDate) {
  document.getElementById(dayId(day))?.focus();
}

/**
 * The month: campaigns as blocks on their day, and offers as strips along the foot of the weeks
 * they start and end in. A press on either opens it, and anywhere else on a day opens the day. One day
 * is a tab stop, and the arrows move between them. On a phone the blocks are dots.
 */
export function MonthGrid({
  calendar,
  now,
  today,
  onOpen,
}: {
  calendar: MarketingCalendar;
  now: Date;
  today: LocalDate;
  onOpen: (day: LocalDate) => void;
}) {
  const { month } = calendar;
  const weeks = monthWeeks(calendar);
  const days = weeks.flatMap((week) => week.days.map((d) => d.day));
  const [last, setLast] = useState<LocalDate | null>(null);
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
        <div
          key={week.days[0].day}
          role="row"
          className="grid grid-cols-7 border-t border-glass-border"
        >
          {week.days.map((d, column) => (
            <DayCell
              key={d.day}
              day={d}
              label={dayLabel(calendar, d.day, now)}
              // The days of another month start with its name: "Nov 29", "Jan 1".
              namesMonth={!d.inMonth && (column === 0 || d.day.endsWith("-01"))}
              today={today}
              tabStop={d.day === tabStop}
              onFocus={() => setLast(d.day)}
              onOpen={() => onOpen(d.day)}
            >
              <OfferRoom week={week} />
              <OfferStrips week={week} column={column} now={now} />
            </DayCell>
          ))}
        </div>
      ))}
    </div>
  );
}

function DayCell({
  day: { day, inMonth, campaigns, offersLeftOut },
  label,
  namesMonth,
  today,
  tabStop,
  onFocus,
  onOpen,
  children,
}: {
  day: CalendarDay;
  label: string;
  namesMonth: boolean;
  today: LocalDate;
  tabStop: boolean;
  onFocus: () => void;
  onOpen: () => void;
  /** Its offers. */
  children: ReactNode;
}) {
  const isToday = day === today;
  const past = day < today;
  const more = [
    ...(campaigns.length > BLOCKS ? [`+${campaigns.length - BLOCKS} more`] : []),
    ...(offersLeftOut > 0 ? [`+${plural(offersLeftOut, "offer")}`] : []),
  ];
  return (
    <div
      role="gridcell"
      data-day={day}
      className={cn(
        "group/day relative flex min-h-14 min-w-0 flex-col border-glass-border p-1 not-first:border-l md:min-h-30 md:p-1.5",
        isToday ? "bg-primary/10" : !inMonth && "bg-background/25"
      )}
    >
      {/* All of the day is the button; what's on it lies over it, and takes its own press. */}
      <button
        type="button"
        id={dayId(day)}
        aria-label={label}
        aria-current={isToday ? "date" : undefined}
        tabIndex={tabStop ? 0 : -1}
        onFocus={onFocus}
        onClick={onOpen}
        className="absolute inset-0 transition-colors outline-none hover:bg-glass-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      />
      <span
        className={cn(
          "pointer-events-none relative flex h-6 shrink-0 items-center gap-1.5 text-[13px] font-semibold tabular-nums max-md:justify-center md:px-1",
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
        {past ? null : (
          <Plus
            aria-hidden
            className="ml-auto size-6 rounded-full bg-glass-strong p-1 text-foreground opacity-0 transition-opacity group-has-[button:is(:hover,:focus-visible)]/day:opacity-100 max-md:hidden"
          />
        )}
      </span>
      {campaigns.length > 0 ? (
        <div className={cn("relative", inMonth ? null : "opacity-60")}>
          <span
            aria-hidden
            className="pointer-events-none mt-0.5 mb-1.5 flex justify-center gap-1 md:hidden"
          >
            {campaigns.slice(0, 3).map((c) => (
              <span key={c.id} className={cn("size-2 rounded-full", STATUS_FILL[c.status])} />
            ))}
          </span>
          <span className="mt-1 flex flex-col gap-1 max-md:hidden">
            {campaigns.slice(0, BLOCKS).map((c) => (
              <CampaignBlock key={c.id} campaign={c} />
            ))}
          </span>
        </div>
      ) : null}
      {more.length > 0 ? (
        <span className="pointer-events-none relative mt-1 flex flex-wrap gap-x-2 px-1 text-xs font-medium text-muted-foreground max-md:hidden">
          {more.map((words) => (
            <span key={words}>{words}</span>
          ))}
        </span>
      ) : null}
      {children}
    </div>
  );
}

/** A campaign on its day, in its status's color: its name on up to two lines, then its time. */
function CampaignBlock({ campaign: c }: { campaign: CalendarCampaign }) {
  return (
    <Link
      href={`${CAMPAIGNS_PATH}/${c.id}`}
      title={c.label}
      aria-label={`${c.label}, ${c.status.toLowerCase()}${c.at ? `, ${campaignFact(c)}` : ""}`}
      className={cn(
        "block min-w-0 rounded-lg px-2 py-1.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        STATUS_BLOCK[c.status],
        STATUS_BLOCK_HOVER[c.status]
      )}
    >
      <span className="line-clamp-2 text-[13px] leading-snug font-semibold wrap-anywhere">
        {c.label}
      </span>
      <span className="mt-0.5 block truncate text-xs text-muted-foreground tabular-nums">
        {c.at ? timeWords(c.at, TEAM_TIMEZONE) : "Draft"}
      </span>
    </Link>
  );
}
