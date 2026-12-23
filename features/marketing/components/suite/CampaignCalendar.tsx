"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useNow } from "@/features/admin/hooks/useNow";
import type {
  CalendarCampaign,
  CampaignStatus,
  MarketingCalendar,
} from "@/features/marketing/marketing.types";
import { OFFERS_PATH } from "@/features/offers/components/admin/offer-words";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassColumns, GlassPanel } from "@/shared/admin/components/glass";
import { ScrollFade } from "@/shared/components/ScrollFade";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import {
  monthDays,
  monthOf,
  shiftMonth,
  teamToday,
  type LocalDate,
} from "@/shared/domain/local-time";
import { localDayWords, monthName, monthWords } from "@/shared/domain/when-words";
import { cn } from "@/shared/lib/utils/general-utils";
import { CampaignStatusBadge } from "../campaign-status";
import { dayLabel, monthGrid, onDay } from "./calendar-grid";
import { PlanDayDialog, type PlannedDraft } from "./PlanDayDialog";
import {
  CALENDAR_PATH,
  campaignFact,
  CAMPAIGNS_PATH,
  newCampaignPath,
  offerFact,
} from "./suite-words";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The chips and dots, in the colors of the status tags (CampaignStatusBadge). */
const TONE: Record<CampaignStatus, string> = {
  DRAFT: "bg-badge-neutral text-badge-neutral-foreground",
  SCHEDULED: "bg-badge-info text-badge-info-foreground",
  SENT: "bg-badge-success text-badge-success-foreground",
};

/** Chips a day shows before "+2 more". */
const CHIPS = 2;

/**
 * Marketing's calendar: one month, with campaigns as chips and offers as bars across the days
 * their code works. A press on a day, or on anything on it, lists that day beside the month
 * (under it below xl): each thing's facts and buttons, and "Start one for this day". On a phone
 * the chips are dots and the bars thin lines. Give it the month as its `key`.
 */
export function CampaignCalendar({
  calendar,
  readAt,
}: {
  calendar: MarketingCalendar;
  /** When the page was read. */
  readAt: Date;
}) {
  // The clock's, not the page's: a calendar left open past midnight would start one for yesterday.
  const now = useNow(readAt);
  const today = teamToday(now);
  const { month, campaigns, offers, unplanned } = calendar;
  const [picked, setPicked] = useState<LocalDate>(
    monthOf(today) === month ? today : monthDays(month).first
  );
  const [planning, setPlanning] = useState<PlannedDraft | null>(null);
  const dayList = useRef<HTMLDivElement>(null);
  const { weeks, lanes, offersLeftOut } = monthGrid(calendar);
  const past = month < monthOf(today);
  const empty = campaigns.length === 0 && offers.length === 0;

  function pick(day: LocalDate) {
    setPicked(day);
    // Under the month, the day's list can be off the screen: then it's brought in.
    const list = dayList.current;
    if (list && list.getBoundingClientRect().top > window.innerHeight - 120) {
      list.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {unplanned.length > 0 ? (
        <GlassPanel title="Drafts with no day yet">
          <ScrollFade>
            <ul className="flex w-max gap-2 py-1">
              {unplanned.map((draft) => (
                <li key={draft.id}>
                  <Button
                    type="button"
                    variant="glass"
                    size="pill-sm"
                    className="max-w-64"
                    onClick={() => setPlanning({ ...draft, day: null })}
                  >
                    <span className="truncate">{draft.label}</span>
                  </Button>
                </li>
              ))}
            </ul>
          </ScrollFade>
        </GlassPanel>
      ) : null}
      <GlassColumns
        sideLabel="The day you picked"
        side={
          <div ref={dayList}>
            <PickedDay
              calendar={calendar}
              day={picked}
              today={today}
              now={now}
              onChangeDay={(c) => setPlanning({ id: c.id, label: c.label, day: c.day })}
            />
          </div>
        }
      >
        <GlassPanel
          title={<span className="text-lead">{monthWords(month)}</span>}
          aside={
            <div className="flex items-center gap-1.5">
              {monthOf(today) === month ? null : (
                <Button asChild variant="glass" size="pill-sm">
                  <Link href={CALENDAR_PATH} scroll={false}>
                    Today
                  </Link>
                </Button>
              )}
              <MonthLink month={shiftMonth(month, -1)} label="Previous month">
                <ChevronLeft />
              </MonthLink>
              <MonthLink month={shiftMonth(month, 1)} label="Next month">
                <ChevronRight />
              </MonthLink>
            </div>
          }
        >
          {/* Past the panel's padding on a phone, so a day is a thumb wide. */}
          <div className="max-sm:-mx-3">
            <div aria-hidden className="grid grid-cols-7 text-meta font-semibold">
              {WEEKDAYS.map((weekday) => (
                <span key={weekday} className="pb-1 pl-1 max-sm:text-center max-sm:pl-0 md:pl-2">
                  {weekday}
                </span>
              ))}
            </div>
            {/* Every week leaves the bars the same room, so the chips line up under them. */}
            <div
              style={{ "--lanes": lanes } as CSSProperties}
              className="overflow-hidden rounded-xl border border-glass-border"
            >
              {weeks.map(({ days, bars }, week) => (
                <div
                  key={week}
                  // The frame draws the outside lines.
                  className="relative grid grid-cols-7 *:nth-7:border-r-0 last:*:border-b-0"
                >
                  {days.map((day, column) =>
                    day === null ? (
                      <span
                        key={column}
                        aria-hidden
                        className="border-r border-b border-glass-border"
                      />
                    ) : (
                      <DayCell
                        key={day}
                        day={day}
                        campaigns={onDay(calendar, day).campaigns}
                        label={dayLabel(calendar, day, now)}
                        picked={day === picked}
                        today={day === today}
                        past={day < today}
                        onPick={() => pick(day)}
                      />
                    )
                  )}
                  {/* Over the days, but a press goes through to the day under it. */}
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 top-9 grid auto-rows-[0.375rem] grid-cols-7 md:top-9.5 md:auto-rows-[1.5rem]"
                  >
                    {bars.map((bar) => (
                      <span
                        key={bar.id}
                        style={{
                          gridColumn: `${bar.column + 1} / span ${bar.span}`,
                          gridRow: bar.lane + 1,
                        }}
                        className={cn(
                          "h-1 min-w-0 overflow-hidden text-caption leading-5 font-semibold md:h-5 md:px-2.5",
                          bar.live
                            ? "bg-badge-offer text-badge-offer-foreground"
                            : "bg-badge-neutral text-badge-neutral-foreground",
                          bar.starts && "ml-1 rounded-l-full",
                          bar.ends && "mr-1 rounded-r-full"
                        )}
                      >
                        <span className="block truncate max-md:hidden">{bar.code}</span>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <p className="text-meta">{hint(month, past, empty)}</p>
            <div className="flex flex-wrap gap-1.5">
              <CampaignStatusBadge status="DRAFT" />
              <CampaignStatusBadge status="SCHEDULED" />
              <CampaignStatusBadge status="SENT" />
              <Badge tone="offer">Offer</Badge>
            </div>
          </div>
          {offersLeftOut > 0 ? (
            <p className="text-meta">
              {offersLeftOut === 1 ? "1 more offer is" : `${offersLeftOut} more offers are`} on this
              month. Press a day to see every one on it.
            </p>
          ) : null}
        </GlassPanel>
      </GlassColumns>
      {planning ? (
        <PlanDayDialog
          key={planning.id}
          draft={planning}
          now={now}
          onClose={() => setPlanning(null)}
          onSaved={(day) => {
            setPlanning(null);
            if (day !== null && monthOf(day) === month) setPicked(day);
          }}
        />
      ) : null}
    </div>
  );
}

function hint(month: string, past: boolean, empty: boolean): string {
  if (past) {
    return empty ? `Nothing went out in ${monthName(month)}.` : "Press a day to see what's on it.";
  }
  return empty
    ? `Nothing in ${monthName(month)} yet. Press a day to start one.`
    : "Press a day to see what's on it, or to start one.";
}

function MonthLink({
  month,
  label,
  children,
}: {
  month: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <Button asChild variant="glass" size="icon-round">
      <Link href={`${CALENDAR_PATH}?month=${month}`} scroll={false} aria-label={label}>
        {children}
      </Link>
    </Button>
  );
}

function DayCell({
  day,
  campaigns,
  label,
  picked,
  today,
  past,
  onPick,
}: {
  day: LocalDate;
  campaigns: CalendarCampaign[];
  label: string;
  picked: boolean;
  today: boolean;
  past: boolean;
  onPick: () => void;
}) {
  const more = campaigns.length - CHIPS;
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={picked}
      aria-current={today ? "date" : undefined}
      onClick={onPick}
      className={cn(
        "flex min-h-13 min-w-0 flex-col gap-1 border-r border-b border-glass-border p-1 text-left transition-colors outline-none hover:bg-glass-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset max-md:items-center md:min-h-28 md:p-1.5",
        picked && "bg-glass-inset"
      )}
    >
      <span className="flex items-center gap-1 text-meta font-semibold">
        <span
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-full",
            past && "text-muted-foreground",
            today && "ring-2 ring-picked ring-inset",
            picked && "bg-picked text-picked-foreground"
          )}
        >
          {Number(day.slice(8))}
        </span>
        {today ? <span className="text-caption max-md:hidden">Today</span> : null}
      </span>
      {/* The bars' room. */}
      <span className="h-[calc(var(--lanes)*0.375rem)] shrink-0 md:h-[calc(var(--lanes)*1.5rem)]" />
      {campaigns.length > 0 ? (
        <>
          <span className="flex gap-1 md:hidden">
            {campaigns.slice(0, 3).map((c) => (
              <span key={c.id} className={cn("size-2 rounded-full", TONE[c.status])} />
            ))}
          </span>
          <span className="flex w-full flex-col gap-1 max-md:hidden">
            {campaigns.slice(0, CHIPS).map((c) => (
              <span
                key={c.id}
                className={cn(
                  "truncate rounded-full px-2.5 text-caption leading-5 font-semibold",
                  TONE[c.status]
                )}
              >
                {c.label}
              </span>
            ))}
            {more > 0 ? (
              <span className="px-1 text-caption font-semibold">{`+${more} more`}</span>
            ) : null}
          </span>
        </>
      ) : null}
    </button>
  );
}

/** The picked day: a way to start one, and everything on it with its facts and buttons. */
function PickedDay({
  calendar,
  day,
  today,
  now,
  onChangeDay,
}: {
  calendar: MarketingCalendar;
  day: LocalDate;
  today: LocalDate;
  now: Date;
  onChangeDay: (campaign: CalendarCampaign) => void;
}) {
  const { campaigns, offers } = onDay(calendar, day);
  const words = localDayWords(day, now);
  return (
    <GlassPanel
      title={<span className="text-lead">{day === today ? `Today, ${words}` : words}</span>}
    >
      {/* First, so a day with a lot on it doesn't push it down. */}
      {day >= today ? (
        <Button asChild size="pill" className="self-start max-sm:w-full">
          <Link href={newCampaignPath({ day })}>Start one for this day</Link>
        </Button>
      ) : null}
      {campaigns.length + offers.length === 0 ? (
        <EmptyLine>{day < today ? "Nothing went out this day." : "Nothing on this day."}</EmptyLine>
      ) : (
        <ul className="divide-y divide-glass-border">
          {campaigns.map((c) => (
            <Item
              key={c.id}
              name={c.label}
              tag={<CampaignStatusBadge status={c.status} />}
              fact={campaignFact(c)}
              href={`${CAMPAIGNS_PATH}/${c.id}`}
            >
              {c.status === "DRAFT" ? (
                <Button type="button" variant="glass" size="pill-sm" onClick={() => onChangeDay(c)}>
                  Change the day
                </Button>
              ) : null}
            </Item>
          ))}
          {offers.map((o) => (
            <Item
              key={o.id}
              name={o.code}
              tag={<Badge tone="offer">Offer</Badge>}
              fact={offerFact(o, today, now)}
              href={`${OFFERS_PATH}/${o.id}`}
            />
          ))}
        </ul>
      )}
    </GlassPanel>
  );
}

function Item({
  name,
  tag,
  fact,
  href,
  children,
}: {
  name: string;
  tag: ReactNode;
  fact: string;
  href: string;
  children?: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <p className="line-clamp-2 min-w-0 text-body font-semibold break-words">{name}</p>
        {tag}
      </div>
      <p className="text-meta">{fact}</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="glass" size="pill-sm">
          <Link href={href} aria-label={`Open ${name}`}>
            Open
          </Link>
        </Button>
        {children}
      </div>
    </li>
  );
}
