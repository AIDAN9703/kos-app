"use client";

/**
 * Charts: the parts of shadcn's chart component (registry new-york-v4) we
 * use, on Recharts 3. Colors are CSS tokens only (`var(--chart-1)` … in
 * app/globals.css): the admin theme switches them on <html>, so there is no
 * per-theme config.
 *
 * The tooltip is the admin's popover look: the opaque glass, its hairline,
 * 12px corners. Its rows lead with the value, strong, then the series name
 * after a short line key; text never wears the series color.
 */

import * as React from "react";
import * as RechartsPrimitive from "recharts";
import { cn } from "@/shared/lib/utils/general-utils";

const INITIAL_DIMENSION = { width: 320, height: 200 } as const;

/** The chart's frame: Recharts' chrome on the theme's tokens. */
function ChartContainer({
  className,
  children,
  initialDimension = INITIAL_DIMENSION,
  ...props
}: React.ComponentProps<"div"> & {
  children: React.ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>["children"];
  initialDimension?: { width: number; height: number };
}) {
  return (
    <div
      data-slot="chart"
      className={cn(
        "flex justify-center text-xs",
        "[&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-axis-tick_text]:tabular-nums",
        "[&_.recharts-cartesian-grid_line]:stroke-chart-grid [&_.recharts-reference-line_line]:stroke-chart-grid",
        "[&_.recharts-rectangle.recharts-tooltip-cursor]:fill-glass-inset [&_.recharts-curve.recharts-tooltip-cursor]:stroke-chart-grid",
        "[&_.recharts-layer]:outline-hidden [&_.recharts-sector]:outline-hidden [&_.recharts-surface]:outline-hidden",
        className
      )}
      {...props}
    >
      <RechartsPrimitive.ResponsiveContainer initialDimension={initialDimension}>
        {children}
      </RechartsPrimitive.ResponsiveContainer>
    </div>
  );
}

const ChartTooltip = RechartsPrimitive.Tooltip;

/** A short stroke of the series color: the tooltip's key (a box would be data ink doing a label's job). */
function LineKey({ color }: { color?: string }) {
  return (
    <span
      aria-hidden
      className="h-0.5 w-3 shrink-0 rounded-full bg-(--key)"
      style={{ "--key": color } as React.CSSProperties}
    />
  );
}

/** The tooltip's glass card, for a chart that lays out its own rows. */
function ChartTooltipFrame({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "grid min-w-36 gap-2 rounded-xl border border-glass-border bg-glass-solid px-3 py-2.5 text-meta text-foreground shadow-overlay",
        className
      )}
      {...props}
    />
  );
}

/**
 * Every chart's twin for screen readers: the same numbers as a table,
 * visually hidden. `rows` are already formatted.
 */
function ChartTable({
  caption,
  columns,
  rows,
}: {
  caption: string;
  columns: string[];
  rows: { key: string; cells: React.ReactNode[] }[];
}) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c} scope="col">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            {r.cells.map((cell, i) =>
              i === 0 ? (
                <th key={i} scope="row">
                  {cell}
                </th>
              ) : (
                <td key={i}>{cell}</td>
              )
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export { ChartContainer, ChartTable, ChartTooltip, ChartTooltipFrame, LineKey as ChartLineKey };
