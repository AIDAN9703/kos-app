"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { BoatThumb } from "@/features/availability/components/FreeBoats";
import type {
  DepartureDay,
  DepartureRow,
  ReadinessChip,
  UpcomingTab,
  UpcomingVM,
} from "@/features/reports/dashboard.types";
import { UPCOMING_TABS, tabDays, weekBands, withToday } from "@/features/reports/domain/dashboard";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { addDays, type LocalDate } from "@/shared/domain/local-time";
import { cn } from "@/shared/lib/utils/general-utils";
import { plural } from "@/shared/lib/utils/plural";
import { FigureTabs } from "./FigureTabs";

/** What a tab says when it lists nothing. */
const EMPTY_TAB: Record<UpcomingTab, string> = {
  next30: "Nothing sails in the next 30 days.",
  next7: "Nothing sails in the next 7 days.",
  notReady: "Every trip in the next 30 days has its owner's OK and a captain.",
  overdue: "No balance is overdue.",
};

/** The tabs whose number asks for work: amber above zero. */
const WORK_TABS: ReadonlySet<UpcomingTab> = new Set(["notReady", "overdue"]);

/** The window tabs, which always list Today first. */
const WINDOW_TABS: ReadonlySet<UpcomingTab> = new Set(["next30", "next7"]);

/**
 * Upcoming trips (PORTALS 9.1), Luke's Charter Dash: four tiles over the
 * list, each with how many trips it lists (Next 30 days, Next 7 days, Not
 * ready, Balance overdue; the last two amber above zero), then every boat
 * the picked one lists by day, Today first on the two window tabs, a muted
 * line before each later Tuesday-to-Monday week. Not period-scoped: it
 * always starts today. The tabs switch over what is already loaded; amounts
 * are in the chips only when the door put them there.
 */
export function UpcomingTripsPanel({ data }: { data: UpcomingVM }) {
  const [tab, setTab] = useState<UpcomingTab>("next30");
  const ids = useId();
  const title = "Upcoming trips";
  const aside = (
    <Button asChild variant="glass" size="pill-sm">
      <Link href="/admin/trips">All trips</Link>
    </Button>
  );

  if (data.days.length === 0) {
    return (
      <GlassPanel title={title} aside={aside}>
        <EmptyLine>Nothing sails in the next {data.span} days.</EmptyLine>
      </GlassPanel>
    );
  }

  return (
    <GlassPanel flush title={title} aside={aside}>
      {/* A container, so the tabs and rows lay out by the panel's width, not the page's. */}
      <div className="@container">
        <FigureTabs
          label="Which trips to list"
          fit="counts"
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
          {/* Keyed by the tab: a fresh list and scroll for each. */}
          <TabList key={tab} tab={tab} days={data.days} today={data.today} />
        </div>
      </div>
    </GlassPanel>
  );
}

/** A tab's list, from the days already loaded: a heading a day, a tile a boat. */
function TabList({
  tab,
  days,
  today,
}: {
  tab: UpcomingTab;
  days: DepartureDay[];
  today: LocalDate;
}) {
  const listed = tabDays(days, tab, today);
  if (listed.length === 0) {
    return <EmptyLine className="px-5 py-5">{EMPTY_TAB[tab]}</EmptyLine>;
  }

  const sections = WINDOW_TABS.has(tab) ? withToday(listed, today) : listed;
  const bands = weekBands(sections);
  const dayName = (day: DepartureDay) =>
    day.date === today ? "Today" : day.date === addDays(today, 1) ? "Tomorrow" : day.label;

  return (
    // Its own scroller from xl, so a busy month doesn't run the page long.
    <div className="mt-2 pb-3 xl:max-h-[600px] xl:overflow-y-auto xl:[scrollbar-width:thin]">
      {sections.map((day) => {
        const band = bands.get(day.date);
        const trips = new Set(day.rows.map((r) => r.tripId)).size;
        return (
          <section key={day.date} aria-label={dayName(day)}>
            {/* A later week starts: Luke's weeks run Tuesday to Monday. */}
            {band ? (
              <div className="flex items-center gap-3 px-5 pt-4 pb-1 text-xs text-muted-foreground">
                <span>{band.label}</span>
                <span aria-hidden className="h-px flex-1 bg-glass-border" />
                <span className="tabular-nums">{plural(band.trips, "trip")}</span>
              </div>
            ) : null}
            <h3 className="z-10 flex items-baseline gap-2 bg-glass-surface px-5 pt-3 pb-2 text-[13px] font-semibold text-foreground xl:sticky xl:top-0">
              {dayName(day)}
              {dayName(day) !== day.label ? (
                <span className="font-normal text-muted-foreground">{day.label}</span>
              ) : null}
              {trips > 0 ? (
                <span className="ml-auto font-normal tabular-nums text-muted-foreground">
                  {plural(trips, "trip")}
                </span>
              ) : null}
            </h3>
            {day.rows.length === 0 ? (
              <EmptyLine className="mx-3 rounded-2xl bg-glass-inset px-3 py-3">
                Nothing sails today.
              </EmptyLine>
            ) : (
              <ul className="grid gap-1.5 px-3">
                {day.rows.map((r) => (
                  <TripRow key={r.tripBoatId} row={r} />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** The Underway chip: out on the water right now. */
const UNDERWAY: ReadinessChip = { kind: "status", label: "Underway", missing: false };

/**
 * A boat leaving, as a tile: its photo; the time it's out and the boat (the
 * tile's link); under them the guest, how many, the trip ref, and the pickup
 * when there is one; then the chips (Underway while it's out, the owner, the
 * captain, the money), on the right once the panel is 46rem wide and under
 * the words below that.
 */
function TripRow({ row: r }: { row: DepartureRow }) {
  return (
    <li className="relative grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 rounded-2xl bg-glass-inset px-3 py-2.5 transition-colors hover:bg-glass-strong @[46rem]:grid-cols-[2.75rem_minmax(0,1fr)_auto]">
      <BoatThumb image={r.image} sizes="44px" className="row-span-2 size-11 rounded-xl" />
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
        <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
          {r.timeRange}
        </span>
        <Link
          href={`/admin/trips/${r.tripId}`}
          title={`${r.tripRef} · ${r.boatName}`}
          className="min-w-0 truncate text-sm font-semibold text-foreground outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-ring"
        >
          {r.boatName}
        </Link>
      </span>
      <span className="col-start-2 min-w-0 truncate text-[13px] text-foreground/85">
        {r.customerName}
        <span className="text-muted-foreground">
          {" "}
          · {r.guests} · <span className="tabular-nums">{r.tripRef}</span>
          {r.pickup ? ` · Pickup at ${r.pickup}` : ""}
        </span>
      </span>
      <span className="col-span-2 flex flex-wrap gap-1.5 pt-1 @[46rem]:col-span-1 @[46rem]:col-start-3 @[46rem]:row-span-2 @[46rem]:row-start-1 @[46rem]:max-w-[22rem] @[46rem]:justify-end @[46rem]:pt-0 sm:@max-[46rem]:col-span-1 sm:@max-[46rem]:col-start-2">
        {r.underway ? <Chip chip={UNDERWAY} /> : null}
        {r.chips.map((c) => (
          <Chip key={c.kind} chip={c} />
        ))}
      </span>
    </li>
  );
}

/** Readiness in words: quiet when it's there, amber when it's missing, gold while the boat is out. */
function Chip({ chip }: { chip: ReadinessChip }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-medium",
        chip.missing
          ? "bg-warning-soft font-semibold text-warning ring-1 ring-warning/40 ring-inset"
          : chip.kind === "status"
            ? "bg-highlight/15 font-semibold text-highlight"
            : "bg-glass-strong text-foreground/75"
      )}
    >
      {chip.label}
    </span>
  );
}
