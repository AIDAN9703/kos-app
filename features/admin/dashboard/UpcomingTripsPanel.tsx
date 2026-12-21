"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { BoatThumb } from "@/features/availability/components/FreeBoats";
import { useRovingIndex } from "@/features/admin/hooks/useRovingIndex";
import type {
  DayCount,
  DepartureDay,
  DepartureRow,
  ReadinessChip,
  UpcomingTab,
  UpcomingVM,
} from "@/features/reports/dashboard.types";
import {
  UPCOMING_TABS,
  stripDays,
  tabDays,
  tripsPerDay,
  weekBands,
  withToday,
} from "@/features/reports/domain/dashboard";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { ChartTable } from "@/shared/components/ui/chart";
import { useIsMobile } from "@/shared/lib/hooks/use-mobile";
import { addDays, type LocalDate } from "@/shared/domain/local-time";
import { cn } from "@/shared/lib/utils/general-utils";
import { plural } from "@/shared/lib/utils/plural";
import { FigureTabs } from "./FigureTabs";

/** How long a picked day stays lit after the list scrolls to it. */
const FLASH_MS = 1400;

/** What a tab says when it lists nothing. */
const EMPTY_TAB: Record<UpcomingTab, string> = {
  next30: "Nothing sails in the next 30 days.",
  next7: "Nothing sails in the next 7 days.",
  notReady: "Every trip in the next 30 days has its owner's OK and a captain.",
  overdue: "No balance is overdue.",
};

/** What the day strip counts on each tab, for its screen-reader name and table. */
const STRIP_WORDS: Record<UpcomingTab, string> = {
  next30: "Trips",
  next7: "Trips",
  notReady: "Trips not ready",
  overdue: "Trips with a balance overdue",
};

/** The tabs whose number asks for work: amber above zero. */
const WORK_TABS: ReadonlySet<UpcomingTab> = new Set(["notReady", "overdue"]);

/** The window tabs, which always list Today first. */
const WINDOW_TABS: ReadonlySet<UpcomingTab> = new Set(["next30", "next7"]);

/**
 * Upcoming trips (PORTALS 9.1), Luke's Charter Dash: four tabs over the
 * list, each with how many trips it lists (Next 30 days, Next 7 days, Not
 * ready, Balance overdue; the last two amber above zero). Under them the
 * tab's days as a strip, a column a day, then every boat it lists by day,
 * Today first on the two window tabs, a muted line before each later
 * Tuesday-to-Monday week. Picking a day on the strip scrolls the list to it
 * and lights it briefly. Not period-scoped: it always starts today. The tabs
 * switch over what is already loaded; amounts are in the chips only when
 * the door put them there.
 */
export function UpcomingTripsPanel({ data }: { data: UpcomingVM }) {
  const [tab, setTab] = useState<UpcomingTab>("next30");
  const ids = useId();
  const title = "Upcoming trips";

  if (data.days.length === 0) {
    return (
      <GlassPanel title={title}>
        <EmptyLine>Nothing sails in the next {data.span} days.</EmptyLine>
      </GlassPanel>
    );
  }

  return (
    <GlassPanel flush title={title}>
      {/* A container, so the tabs lay out by the panel's width, not the page's. */}
      <div className="@container">
        <FigureTabs
          label="Which trips to list"
          tabs={UPCOMING_TABS.map((t) => ({
            key: t.key,
            label: t.label,
            figure: data.counts[t.key].toLocaleString("en-US"),
            warn: WORK_TABS.has(t.key) && data.counts[t.key] > 0,
          }))}
          active={tab}
          onPick={setTab}
          idOf={(key) => `${ids}-${key}`}
          panelId={`${ids}-list`}
        />
        <div role="tabpanel" id={`${ids}-list`} aria-labelledby={`${ids}-${tab}`}>
          {/* Keyed by the tab: a fresh strip, list and scroll for each. */}
          <TabList key={tab} tab={tab} days={data.days} today={data.today} />
        </div>
      </div>
    </GlassPanel>
  );
}

/** A tab's strip and list, from the days already loaded. */
function TabList({
  tab,
  days,
  today,
}: {
  tab: UpcomingTab;
  days: DepartureDay[];
  today: LocalDate;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const listed = tabDays(days, tab, today);
  if (listed.length === 0) {
    return <EmptyLine className="px-5 py-5">{EMPTY_TAB[tab]}</EmptyLine>;
  }

  const sections = WINDOW_TABS.has(tab) ? withToday(listed, today) : listed;
  const bands = weekBands(sections);
  const perDay = tripsPerDay(listed, today, stripDays(tab));
  const dayName = (day: DepartureDay) =>
    day.date === today ? "Today" : day.date === addDays(today, 1) ? "Tomorrow" : day.label;

  /** Scrolls the list to a day (inside its own scroller from xl, the page below), then lights it. */
  const pick = (date: string) => {
    const box = listRef.current;
    const section = box?.querySelector<HTMLElement>(`[data-day="${date}"]`);
    if (!box || !section) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior = smooth ? "smooth" : "auto";
    if (box.scrollHeight > box.clientHeight) box.scrollTo({ top: section.offsetTop, behavior });
    else section.scrollIntoView({ block: "start", behavior });
    section.querySelector("a")?.focus({ preventScroll: true });
    setFlash(date);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), FLASH_MS);
  };

  return (
    <>
      <div className="pt-4">
        <DayStrip days={perDay} what={STRIP_WORDS[tab]} onPick={pick} />
      </div>
      <div
        ref={listRef}
        className="relative border-t border-glass-border xl:max-h-[640px] xl:overflow-y-auto xl:[scrollbar-width:thin]"
      >
        {sections.map((day, i) => {
          const band = bands.get(day.date);
          const trips = new Set(day.rows.map((r) => r.tripId)).size;
          const last = i === sections.length - 1;
          return (
            <section
              key={day.date}
              data-day={day.date}
              aria-label={dayName(day)}
              className="scroll-mt-24 xl:scroll-mt-0"
            >
              {/* A later week starts: Luke's weeks run Tuesday to Monday. */}
              {band ? (
                <div className="flex items-baseline justify-between gap-3 border-b border-glass-border px-5 pt-3 pb-1.5 text-xs text-muted-foreground">
                  <span>{band.label}</span>
                  <span className="tabular-nums">{plural(band.trips, "trip")}</span>
                </div>
              ) : null}
              <h3 className="z-10 flex items-baseline justify-between gap-3 border-b border-glass-border bg-glass-surface px-5 py-2 text-[13px] font-semibold text-foreground xl:sticky xl:top-0">
                {dayName(day)}
                {dayName(day) !== day.label ? (
                  <span className="mr-auto font-normal text-muted-foreground">{day.label}</span>
                ) : null}
                {trips > 0 ? (
                  <span className="font-normal tabular-nums text-muted-foreground">
                    {plural(trips, "trip")}
                  </span>
                ) : null}
              </h3>
              {day.rows.length === 0 ? (
                <EmptyLine className={cn("px-5 py-3", !last && "border-b border-glass-border")}>
                  Nothing sails today.
                </EmptyLine>
              ) : (
                <ul
                  className={cn(
                    "divide-y divide-glass-border transition-colors duration-700",
                    // The last day runs to the panel's foot.
                    !last && "border-b border-glass-border",
                    flash === day.date && "bg-highlight/10 duration-150"
                  )}
                >
                  {day.rows.map((r) => (
                    <TripRow key={r.tripBoatId} row={r} />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

/** The Underway chip: plain, like a chip that's there. */
const UNDERWAY: ReadinessChip = { kind: "status", label: "Underway", missing: false };

/**
 * A boat leaving: its photo; the time it's out, the boat (the row's link)
 * and the trip ref; the guest, how many, and the pickup when there is one;
 * then the chips (Underway while it's out, the owner, the captain, the
 * money). The chips wrap under the photo on a phone.
 */
function TripRow({ row: r }: { row: DepartureRow }) {
  return (
    <li className="relative grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-5 py-2.5 transition-colors hover:bg-glass-inset">
      <BoatThumb image={r.image} sizes="40px" className="row-span-2 size-10 rounded-xl" />
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
        <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
          {r.timeRange}
        </span>
        <Link
          href={`/admin/trips/${r.tripId}`}
          title={`${r.tripRef} · ${r.boatName}`}
          className="min-w-0 truncate text-sm font-semibold text-foreground outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
        >
          {r.boatName}
        </Link>
      </span>
      <span className="self-baseline text-[13px] tabular-nums text-muted-foreground">
        {r.tripRef}
      </span>
      <span className="col-span-2 col-start-2 min-w-0 truncate text-[13px] text-foreground/85">
        {r.customerName}
        <span className="text-muted-foreground">
          {" "}
          · {r.guests}
          {r.pickup ? ` · Pickup at ${r.pickup}` : ""}
        </span>
      </span>
      <span className="col-span-2 col-start-2 flex flex-wrap gap-1.5 pt-1 max-sm:col-span-3 max-sm:col-start-1">
        {r.underway ? <Chip chip={UNDERWAY} /> : null}
        {r.chips.map((c) => (
          <Chip key={c.kind} chip={c} />
        ))}
      </span>
    </li>
  );
}

/** Readiness in words: plain when it's there, amber when it's missing. */
function Chip({ chip }: { chip: ReadinessChip }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset",
        chip.missing
          ? "bg-warning-soft text-warning ring-warning/40"
          : "bg-glass-strong text-foreground/85 ring-glass-border"
      )}
    >
      {chip.label}
    </span>
  );
}

const tripWords = (d: DayCount) => (d.trips === 0 ? "no trips" : plural(d.trips, "trip"));

/** Below md the strip shows this many days, so each column stays a 24px target on a phone. */
const PHONE_DAYS = 12;

/** Where a caption sits under column `i` of `n`: centred on it, kept inside the strip at the ends. */
function captionAt(i: number, n: number) {
  return {
    left: `${((i + 0.5) / n) * 100}%`,
    transform:
      i < 3
        ? "translateX(-12px)"
        : i > n - 4
          ? "translateX(calc(-100% + 12px))"
          : "translateX(-50%)",
  };
}

/**
 * The strip: a column a day, today first, the days with trips in gold,
 * weekends marked under the baseline; the tab's 7 or 30 days, at most the
 * first 12 on a phone. One tab stop:
 * the arrows, Home and End move along it. Hover, focus or a tap names the
 * day in the caption under it; a click or Enter on a day with trips picks
 * it. A day with none says so and is marked disabled.
 */
function DayStrip({
  days,
  what,
  onPick,
}: {
  days: DayCount[];
  /** What it counts, as the tab lists it: "Trips", "Trips not ready". */
  what: string;
  onPick: (date: string) => void;
}) {
  const phone = useIsMobile();
  const count = phone ? Math.min(PHONE_DAYS, days.length) : days.length;
  const roving = useRovingIndex(count);
  const [tip, setTip] = useState<number | null>(null);
  const most = Math.max(1, ...days.map((d) => d.trips));
  const shown = tip !== null && tip < count ? days[tip] : null;

  return (
    <div className="px-5 pb-4">
      <div
        role="group"
        aria-label={`${what} per day, next ${days.length} days`}
        onKeyDown={roving.onKeyDown}
        onMouseLeave={() => setTip(null)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setTip(null);
        }}
        className="flex h-[72px] items-stretch gap-0.5"
      >
        {days.map((d, i) => (
          <button
            key={d.date}
            ref={roving.refFor(i)}
            type="button"
            tabIndex={i === roving.index ? 0 : -1}
            aria-label={`${d.label}, ${tripWords(d)}`}
            aria-disabled={d.trips === 0 || undefined}
            onMouseEnter={() => setTip(i)}
            onFocus={() => {
              roving.setIndex(i);
              setTip(i);
            }}
            onClick={() => {
              setTip(i);
              if (d.trips > 0) onPick(d.date);
            }}
            className={cn(
              "group flex min-w-0 flex-1 items-end justify-center rounded-[4px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              i >= PHONE_DAYS && "max-md:hidden",
              tip === i && "bg-glass-strong",
              d.trips > 0 ? "cursor-pointer" : "cursor-default"
            )}
          >
            {d.trips > 0 ? (
              <span
                className={cn(
                  "w-full max-w-6 rounded-t-[4px] bg-highlight transition-opacity motion-safe:animate-bar-grow",
                  tip === i ? "opacity-100" : "opacity-85"
                )}
                style={{
                  height: `${Math.max(14, (d.trips / most) * 100)}%`,
                  animationDelay: `${i * 16}ms`,
                }}
              />
            ) : (
              <span className="h-0.5 w-full max-w-6 rounded-full bg-chart-muted" />
            )}
          </button>
        ))}
      </div>
      {/* Weekends: a short line under each Saturday and Sunday column. */}
      <div aria-hidden className="mt-1 flex h-0.5 gap-0.5">
        {days.map((d, i) => (
          <span
            key={d.date}
            className={cn("flex flex-1 justify-center", i >= PHONE_DAYS && "max-md:hidden")}
          >
            {d.weekend ? (
              <span className="h-full w-full max-w-6 rounded-full bg-chart-ahead" />
            ) : null}
          </span>
        ))}
      </div>
      {/* The caption: the first and last day, or the day being pointed at, under its column. */}
      <div aria-hidden className="relative mt-1.5 h-4 text-xs tabular-nums text-muted-foreground">
        {shown && tip !== null ? (
          <span className="absolute top-0 whitespace-nowrap" style={captionAt(tip, count)}>
            {shown.label} ·{" "}
            <span className="font-semibold text-foreground">{tripWords(shown)}</span>
          </span>
        ) : (
          <span className="flex justify-between">
            <span>Today</span>
            <span>{days[count - 1]?.label}</span>
          </span>
        )}
      </div>
      <ChartTable
        caption={`${what} per day, next ${days.length} days (days not listed have none)`}
        columns={["Day", "Trips"]}
        rows={days
          .filter((d) => d.trips > 0)
          .map((d) => ({ key: d.date, cells: [d.label, d.trips] }))}
      />
    </div>
  );
}
