"use client";

import { useState } from "react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { SegmentedPills } from "@/shared/admin/filters/SegmentedPills";
import { GlassPanel } from "@/shared/admin/components/glass";
import { formatCentsAsWholeDollars } from "@/shared/lib/utils/money-utils";
import type { MonthlyPoint } from "../owner.types";

type Measure = "earnings" | "charters";

const MEASURES: Record<
  Measure,
  { label: string; value: (p: MonthlyPoint) => number; format: (n: number) => string }
> = {
  earnings: {
    label: "Earnings",
    value: (p) => p.earningsCents / 100,
    format: (dollars) => formatCentsAsWholeDollars(Math.round(dollars * 100)),
  },
  charters: {
    label: "Charters",
    value: (p) => p.charters,
    format: (n) => `${n} ${n === 1 ? "charter" : "charters"}`,
  },
};

/** Below this many pixels a month, the axis names every other month. */
const NARROW_MONTH_PX = 36;

/**
 * The last 12 months as bars in the theme's primary (navy for owners), the
 * current month in the gold highlight, like the earnings preview on
 * /list-your-boat, and the months booked ahead paler. Earnings and charter
 * counts have different scales, so they toggle instead of sharing an axis.
 * On a narrow chart the axis names every other month, counted from the
 * current one, so this month's bar always has its name. A hidden table
 * carries the same numbers for screen readers.
 */
export function EarningsChart({
  monthly,
  title = "Last 12 months",
  className,
}: {
  monthly: MonthlyPoint[];
  title?: string;
  className?: string;
}) {
  const [measure, setMeasure] = useState<Measure>("earnings");
  const [width, setWidth] = useState(0);
  const { value, format } = MEASURES[measure];
  const data = monthly.map((p) => ({ ...p, value: value(p) }));
  const isEmpty = data.every((p) => p.value === 0);
  // The current month is the last one that isn't ahead of today.
  const currentIndex = data.reduce((last, p, i) => (p.future ? last : i), data.length - 1);
  // The legend names only the bars that are drawn: no "Sailed" or "Booked ahead" key over empty months.
  const hasPast = data.some((p, i) => i < currentIndex && p.value > 0);
  const hasCurrent = (data[currentIndex]?.value ?? 0) > 0;
  const hasFuture = data.some((p) => p.future && p.value > 0);
  const yAxisWidth = measure === "earnings" ? 48 : 24;
  const everyOther = width > 0 && (width - yAxisWidth) / data.length < NARROW_MONTH_PX;
  const showLabel = (i: number) => !everyOther || (i - currentIndex) % 2 === 0;
  // The axis spans more than a year: the first label and each January carry it ("Jan '26").
  const firstShown = data.findIndex((_, i) => showLabel(i));
  const tickWords = (label: string, i: number) => {
    if (!showLabel(i)) return "";
    const key = data[i]?.key;
    return key && (i === firstShown || key.endsWith("-01"))
      ? `${label} '${key.slice(2, 4)}`
      : label;
  };

  return (
    <GlassPanel
      title={title}
      className={className}
      aside={
        <SegmentedPills
          label="Measure"
          size="sm"
          value={measure}
          onChange={setMeasure}
          options={[
            { value: "earnings", label: "Earnings" },
            { value: "charters", label: "Charters" },
          ]}
        />
      }
    >
      <div className="relative h-60">
        <ResponsiveContainer width="100%" height="100%" onResize={(w) => setWidth(w)}>
          <BarChart
            data={data}
            margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
            barCategoryGap="28%"
          >
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              interval={0}
              tickMargin={10}
              tickFormatter={tickWords}
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={yAxisWidth}
              allowDecimals={false}
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
              tickFormatter={(n: number) =>
                measure === "earnings"
                  ? n >= 1000
                    ? `$${Math.round(n / 1000)}k`
                    : `$${n}`
                  : String(n)
              }
            />
            <Tooltip
              // A tint of the text color, so the hovered month shows on white and on the dark canvas.
              cursor={{ fill: "var(--glass-strong)", radius: 8 }}
              content={({ active, payload }) => {
                const point = payload?.[0]?.payload as
                  | (MonthlyPoint & { value: number })
                  | undefined;
                if (!active || !point) return null;
                return (
                  <div className="rounded-xl border border-glass-border bg-popover px-3 py-2 text-sm shadow-lg">
                    <p className="font-semibold text-foreground">{point.longLabel}</p>
                    <p className="text-muted-foreground tabular-nums">
                      {format(point.value)}
                      {point.future ? " booked" : ""}
                    </p>
                  </div>
                );
              }}
            />
            <Bar dataKey="value" radius={[6, 6, 6, 6]} maxBarSize={30} animationDuration={500}>
              {data.map((p, i) => (
                <Cell
                  key={p.key}
                  fill={i === currentIndex ? "var(--highlight)" : "var(--primary)"}
                  fillOpacity={i === currentIndex ? 1 : p.future ? 0.25 : 0.8}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
        {isEmpty ? (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
            No charters in the last 12 months yet
          </p>
        ) : null}
      </div>

      {isEmpty ? null : (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {hasPast ? (
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-sm bg-primary/80" /> Sailed
            </span>
          ) : null}
          {hasCurrent ? (
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-sm bg-highlight" /> This month
            </span>
          ) : null}
          {hasFuture ? (
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-sm bg-primary/25" /> Booked ahead
            </span>
          ) : null}
        </p>
      )}

      <table className="sr-only">
        <caption>{MEASURES[measure].label} by month</caption>
        <thead>
          <tr>
            <th>Month</th>
            <th>Charters</th>
            <th>Earnings</th>
          </tr>
        </thead>
        <tbody>
          {monthly.map((p) => (
            <tr key={p.key}>
              <td>{p.longLabel}</td>
              <td>{p.charters}</td>
              <td>{formatCentsAsWholeDollars(p.earningsCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </GlassPanel>
  );
}
