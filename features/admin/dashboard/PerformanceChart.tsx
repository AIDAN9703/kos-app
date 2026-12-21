"use client";

import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Rectangle,
  XAxis,
  YAxis,
  useActiveTooltipLabel,
  useIsTooltipActive,
  type BarShapeProps,
  type XAxisTickContentProps,
} from "recharts";
import type { ChartSlot } from "@/features/reports/dashboard.types";
import {
  ChartContainer,
  ChartLineKey,
  ChartTooltip,
  ChartTooltipFrame,
} from "@/shared/components/ui/chart";
import { periodWords, type PeriodPick } from "@/shared/domain/period";
import { cn } from "@/shared/lib/utils/general-utils";
import { THIN_TICKS_FROM, axisTick, metricWords, slotTick, type Metric } from "./dashboard-charts";

/**
 * The Dashboard's column chart and its key: Performance's four figures
 * (PerformancePanel), and the money-free Trips chart (TripsPanel), whose
 * bars carry the trips only.
 */

type Row<S extends ChartSlot> = S & { value: number };

/** A bar's color: gold in the period, muted outside it; a booked-ahead one outside it is drawn in --chart-ahead. */
const barColor = (slot: Pick<ChartSlot, "inPeriod" | "ahead">) =>
  slot.inPeriod ? "var(--highlight)" : slot.ahead ? "var(--chart-ahead)" : "var(--chart-muted)";

/**
 * The picked figure over the series: the period's bars gold, the rest
 * muted, booked-ahead months outlined with a faint fill; hovering or
 * focusing a bar dims the others (never below a floor, so none vanishes). Arrow keys move along it (Recharts' keyboard layer), Enter or a
 * click opens the bar's period. The tooltip lists `tooltipMetrics` only:
 * the figures the bars carry (all four on Performance, trips alone on
 * Trips), so none reads as missing.
 */
export function MetricChart<S extends ChartSlot>({
  series,
  metric,
  tooltipMetrics,
  onOpen,
}: {
  series: S[];
  metric: Metric<S>;
  tooltipMetrics: readonly Metric<S>[];
  onOpen: (key: string) => void;
}) {
  const [active, setActive] = useState<string | null>(null);
  const rows = useMemo<Row<S>[]>(
    () => series.map((s) => ({ ...s, value: metric.of(s) })),
    [series, metric]
  );

  if (rows.length === 0) {
    return (
      <div className="grid h-56 place-items-center text-sm text-muted-foreground sm:h-60">
        No trips have sailed yet.
      </div>
    );
  }

  const max = Math.max(0, ...rows.map((r) => r.value));
  const thin = rows.length >= THIN_TICKS_FROM;
  const openActive = (e: KeyboardEvent) => {
    if ((e.key === "Enter" || e.key === " ") && active) {
      e.preventDefault();
      onOpen(active);
    }
  };

  return (
    <div
      onKeyDown={openActive}
      className="rounded-xl has-[.recharts-surface:focus-visible]:ring-2 has-[.recharts-surface:focus-visible]:ring-ring"
    >
      <ChartContainer className="@container h-56 w-full sm:h-60 [&_.recharts-surface]:cursor-pointer">
        <BarChart
          data={rows}
          margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
          barCategoryGap="20%"
          title={`${metric.label} by bar. Arrow keys move between bars; Enter opens one.`}
          onClick={(state) => {
            if (state.activeLabel != null) onOpen(String(state.activeLabel));
          }}
        >
          <ActiveSlot onChange={setActive} />
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="key"
            interval={0}
            tickLine={false}
            axisLine={false}
            height={22}
            tick={({ x, y, index }: XAxisTickContentProps) => (
              <text
                x={x}
                y={y}
                dy={12}
                textAnchor="middle"
                className={cn(
                  "fill-muted-foreground text-xs tabular-nums",
                  // Every other label on a narrow chart.
                  thin && index % 2 === 1 && "@max-[34rem]:hidden"
                )}
              >
                {rows[index] ? slotTick(rows[index], index) : ""}
              </text>
            )}
          />
          <YAxis
            width="auto"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tickCount={5}
            allowDecimals={false}
            // An all-zero chart still gets a scale: $0 to $1,000, or 0 to 4 trips.
            domain={[
              (min: number) => Math.min(0, min),
              (top: number) => (top > 0 ? top : metric.money ? 100_000 : 4),
            ]}
            tickFormatter={axisTick(metric, max)}
          />
          <ChartTooltip
            cursor={{ radius: 6 }}
            isAnimationActive={false}
            content={({ active: on, payload }) => {
              const row = payload?.[0]?.payload as Row<S> | undefined;
              return on && row ? (
                <SlotTooltip row={row} metric={metric} metrics={tooltipMetrics} />
              ) : null;
            }}
          />
          {/* Animation "auto": off for reduced motion. */}
          <Bar
            dataKey="value"
            maxBarSize={24}
            animationDuration={500}
            animationEasing="ease-out"
            shape={(props: BarShapeProps) => {
              const row = props.payload as Row<S>;
              const color = barColor(row);
              const dim = active !== null && active !== row.key ? (row.inPeriod ? 0.45 : 0.6) : 1;
              return (
                <Rectangle
                  {...props}
                  radius={[4, 4, 0, 0]}
                  fill={color}
                  fillOpacity={(row.ahead ? AHEAD_FILL : 1) * dim}
                  stroke={row.ahead ? color : "none"}
                  strokeWidth={1.5}
                  strokeOpacity={dim}
                  style={{
                    transition: "fill-opacity 160ms ease-out, stroke-opacity 160ms ease-out",
                  }}
                />
              );
            }}
          />
        </BarChart>
      </ChartContainer>
    </div>
  );
}

/** A booked-ahead bar's fill under its outline. */
const AHEAD_FILL = 0.22;

/**
 * The chart's key, so no color needs a hover: the period's bars, the
 * months around it, booked ahead (each only when drawn). On the right,
 * while Expenses is picked, what Expenses is made of.
 */
export function ChartKey({
  period,
  series,
  hint,
}: {
  period: PeriodPick;
  series: readonly Pick<ChartSlot, "inPeriod" | "ahead">[];
  hint: ReactNode;
}) {
  const others = series.some((s) => !s.inPeriod);
  const items = [
    others && { key: "in", label: periodWords(period), swatch: "bg-highlight" },
    others && { key: "out", label: "Other months", swatch: "bg-chart-muted" },
    series.some((s) => s.ahead) && {
      key: "ahead",
      label: "Booked ahead",
      swatch: "border-[1.5px] border-chart-ahead bg-chart-ahead/20",
    },
  ].filter((item) => item !== false);
  if (items.length === 0 && !hint) return null;
  return (
    <div className="flex min-h-5 flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-xs text-muted-foreground">
      {items.map((item) => (
        <span key={item.key} className="flex items-center gap-1.5">
          <span aria-hidden className={cn("size-2.5 shrink-0 rounded-[3px]", item.swatch)} />
          {item.label}
        </span>
      ))}
      {hint ? (
        <span className="ml-auto flex items-center gap-1">
          GMV less KOS net
          {hint}
        </span>
      ) : null}
    </div>
  );
}

/** Tells the chart which bar the pointer or the keyboard is on. */
function ActiveSlot({ onChange }: { onChange: (key: string | null) => void }) {
  const label = useActiveTooltipLabel();
  const on = useIsTooltipActive();
  const key = on && label != null ? String(label) : null;
  useEffect(() => onChange(key), [key, onChange]);
  return null;
}

/** The bar's figures (`metrics`), the picked one first and strongest. */
function SlotTooltip<S extends ChartSlot>({
  row,
  metric,
  metrics,
}: {
  row: Row<S>;
  metric: Metric<S>;
  metrics: readonly Metric<S>[];
}) {
  const ordered = [metric, ...metrics.filter((m) => m.key !== metric.key)];
  return (
    <ChartTooltipFrame className="min-w-44">
      <div className="flex items-baseline justify-between gap-4 font-medium text-muted-foreground">
        <span>{row.label}</span>
        {row.ahead ? <span className="text-xs font-normal">Booked ahead</span> : null}
      </div>
      <div className="grid gap-1.5">
        {ordered.map((m, i) => (
          <div key={m.key} className="flex items-center gap-2 leading-none">
            {i === 0 ? (
              <ChartLineKey color={barColor(row)} />
            ) : (
              <span aria-hidden className="w-3 shrink-0" />
            )}
            <span
              className={
                i === 0
                  ? "text-[15px] font-semibold text-foreground"
                  : "font-medium text-foreground/80"
              }
            >
              {metricWords(m, m.of(row))}
            </span>
            <span className="text-muted-foreground">{m.label}</span>
          </div>
        ))}
      </div>
    </ChartTooltipFrame>
  );
}
