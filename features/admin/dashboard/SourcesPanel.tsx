"use client";

import { useMemo, useState } from "react";
import { Pie, PieChart, Sector, type PieSectorShapeProps } from "recharts";
import { useRovingIndex } from "@/features/admin/hooks/useRovingIndex";
import type { SourcesVM } from "@/features/reports/dashboard.types";
import { BOOKING_SOURCE_LABELS } from "@/features/trips/trip-presentation";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters/SegmentedPills";
import { ChartContainer, ChartTable } from "@/shared/components/ui/chart";
import { periodPhrase } from "@/shared/domain/period";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCentsAsWholeDollars, formatCentsCompact } from "@/shared/lib/utils/money-utils";
import {
  REST,
  rankedSources,
  shareWords,
  sliceOf,
  sourceSlices,
  type SliceId,
  type SourceMode,
  type SourceRow,
} from "./dashboard-charts";

const MODES = [
  { value: "count" as const, label: "Bookings" },
  { value: "gross" as const, label: "GMV" },
];

/**
 * Where bookings come from (PORTALS 9.1): the trips booked in the period by
 * source, as a donut and a ranked list, by bookings or by GMV. Pointing at
 * a slice lights its rows and pointing at a row its slice; the middle then
 * shows that one's figure and share. Without money (Operations, or money
 * hidden) the door sends counts only: no Bookings | GMV pills, and the
 * screen-reader table has no GMV columns.
 */
export function SourcesPanel({ data }: { data: SourcesVM }) {
  const [picked, setMode] = useState<SourceMode>("count");
  const [hot, setHot] = useState<SliceId | null>(null);
  const mode: SourceMode = data.money ? picked : "count";
  const rows = useMemo(
    () => (data.money ? rankedSources(data.sources, mode) : rankedSources(data.sources, "count")),
    [data, mode]
  );
  const slices = useMemo(
    () => (data.money ? sourceSlices(data.sources, mode) : sourceSlices(data.sources, "count")),
    [data, mode]
  );
  const { sources } = data;
  const title = "Where bookings come from";

  if (sources.total === 0) {
    return (
      <GlassPanel title={title}>
        <EmptyLine>
          {data.period.kind === "all"
            ? "No trips booked yet."
            : `${periodPhrase("No trips booked", data.period)}.`}
        </EmptyLine>
      </GlassPanel>
    );
  }

  const figure = (v: number) =>
    mode === "count" ? v.toLocaleString("en-US") : formatCentsAsWholeDollars(v);
  /** The middle is narrow: GMV goes compact from $10,000. */
  const centreFigure = (v: number) =>
    mode === "gross" && v >= 1_000_000 ? formatCentsCompact(v) : figure(v);
  /** The slice that's lit: a source's own, or "Everything else" for the rest. */
  const litSlice: SliceId | null = hot === null || hot === REST ? hot : sliceOf(hot);
  const hotRow = hot && hot !== REST ? rows.find((r) => r.source === hot) : undefined;
  const hotSlice = hot === REST ? slices.find((s) => s.id === REST) : undefined;
  const centre = hotRow ?? hotSlice;
  const total = data.money && mode === "gross" ? data.sources.totalGrossCents : sources.total;
  /** A row is lit with its own source, or with "Everything else" when it's one of those. */
  const lit = (r: SourceRow) => hot === r.source || (hot === REST && sliceOf(r.source) === REST);

  return (
    <GlassPanel
      title={title}
      aside={
        data.money ? (
          <SegmentedPills
            size="sm"
            label="Count by"
            options={MODES}
            value={mode}
            onChange={(m) => {
              setMode(m);
              setHot(null);
            }}
          />
        ) : null
      }
    >
      {rows.length === 0 ? (
        <EmptyLine>{periodPhrase("No booking has a total yet", data.period)}.</EmptyLine>
      ) : (
        <div className="grid items-center gap-5 sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-7">
          <div aria-hidden className="relative mx-auto size-44 sm:size-[200px]">
            <ChartContainer className="size-full">
              <PieChart
                margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
                accessibilityLayer={false}
              >
                <Pie
                  data={slices}
                  dataKey="value"
                  nameKey="label"
                  innerRadius="62%"
                  outerRadius="100%"
                  startAngle={90}
                  endAngle={-270}
                  paddingAngle={0}
                  cornerRadius={3}
                  rootTabIndex={-1}
                  animationDuration={500}
                  animationEasing="ease-out"
                  onMouseEnter={(_, i) => setHot(slices[i]?.id ?? null)}
                  onMouseLeave={() => setHot(null)}
                  shape={(props: PieSectorShapeProps) => {
                    const slice = slices[props.index];
                    const dimmed = litSlice !== null && slice?.id !== litSlice;
                    return (
                      <Sector
                        {...props}
                        fill={slice?.hue}
                        // The 2px gap between slices, in the panel's color.
                        stroke="var(--glass-surface)"
                        strokeWidth={2}
                        fillOpacity={dimmed ? 0.3 : 1}
                        style={{ transition: "fill-opacity 160ms ease-out" }}
                      />
                    );
                  }}
                />
              </PieChart>
            </ChartContainer>
            <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
              <span
                key={centre ? `${mode}-${centre.label}` : mode}
                className="text-2xl leading-none font-semibold tracking-tight text-foreground motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200"
              >
                {centreFigure(centre?.value ?? total)}
              </span>
              <span className="mt-1.5 max-w-28 truncate text-xs text-muted-foreground">
                {centre
                  ? `${centre.label} · ${shareWords(centre.share)}`
                  : mode === "count"
                    ? sources.total === 1
                      ? "booking"
                      : "bookings"
                    : "GMV booked"}
              </span>
            </div>
          </div>
          <SourceList rows={rows} figure={figure} lit={lit} anyLit={hot !== null} onHot={setHot} />
        </div>
      )}
      {data.money ? (
        <ChartTable
          caption={periodPhrase("Trips booked by source", data.period)}
          columns={["Source", "Bookings", "Share of bookings", "GMV", "Share of GMV"]}
          rows={data.sources.rows.map((r) => ({
            key: r.source,
            cells: [
              BOOKING_SOURCE_LABELS[r.source],
              r.count,
              shareWords(r.share),
              formatCentsAsWholeDollars(r.grossCents),
              shareWords(r.grossShare),
            ],
          }))}
        />
      ) : (
        <ChartTable
          caption={periodPhrase("Trips booked by source", data.period)}
          columns={["Source", "Bookings", "Share of bookings"]}
          rows={data.sources.rows.map((r) => ({
            key: r.source,
            cells: [BOOKING_SOURCE_LABELS[r.source], r.count, shareWords(r.share)],
          }))}
        />
      )}
    </GlassPanel>
  );
}

/**
 * The ranked list: a swatch, the source, its figure, its share and a thin
 * bar (the largest runs full), the bar on a row of its own on a phone. A
 * listbox with one tab stop: the arrows, Home and End move along it, and
 * the focused row lights its slice like a pointer does.
 */
function SourceList({
  rows,
  figure,
  lit,
  anyLit,
  onHot,
}: {
  rows: SourceRow[];
  figure: (value: number) => string;
  lit: (row: SourceRow) => boolean;
  anyLit: boolean;
  onHot: (id: SliceId | null) => void;
}) {
  const roving = useRovingIndex(rows.length, { orientation: "vertical" });
  const most = rows[0]?.value ?? 1;

  return (
    <ol
      role="listbox"
      aria-label="Sources, most first"
      onKeyDown={roving.onKeyDown}
      onMouseLeave={() => onHot(null)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onHot(null);
      }}
      className="-mx-2 grid gap-px"
    >
      {rows.map((r, i) => (
        <li
          key={r.source}
          ref={roving.refFor(i)}
          role="option"
          aria-selected={lit(r)}
          tabIndex={i === roving.index ? 0 : -1}
          onMouseEnter={() => onHot(r.source)}
          onFocus={() => {
            roving.setIndex(i);
            onHot(r.source);
          }}
          className={cn(
            "grid grid-cols-[0.625rem_minmax(0,1fr)_auto_3.25rem] items-center gap-x-3 gap-y-1.5 rounded-lg px-2 py-1.5 text-sm outline-none transition-[opacity,background-color] duration-150 sm:grid-cols-[0.625rem_minmax(0,6.5rem)_minmax(0,1fr)_auto_3.25rem]",
            "focus-visible:ring-2 focus-visible:ring-ring",
            lit(r) ? "bg-glass-inset" : anyLit && "opacity-45"
          )}
        >
          <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: r.hue }} />
          <span className="truncate text-foreground">{r.label}</span>
          <span
            aria-hidden
            className="h-1 overflow-hidden rounded-full bg-glass-inset max-sm:col-span-3 max-sm:col-start-2 max-sm:row-start-2"
          >
            <span
              className="block h-full rounded-full motion-safe:animate-bar-grow-x"
              style={{
                width: `${(r.value / most) * 100}%`,
                background: r.hue,
                animationDelay: `${120 + i * 40}ms`,
              }}
            />
          </span>
          <span className="text-right font-semibold tabular-nums text-foreground">
            {figure(r.value)}
          </span>
          <span className="text-right tabular-nums text-muted-foreground">
            {shareWords(r.share)}
          </span>
        </li>
      ))}
    </ol>
  );
}
