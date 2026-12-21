"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FiguresBehind } from "@/features/money/components/MoneyRow";
import type { TripSlot, TripsVM } from "@/features/reports/dashboard.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { ChartTable } from "@/shared/components/ui/chart";
import { periodWords, slotPeriod } from "@/shared/domain/period";
import { cn } from "@/shared/lib/utils/general-utils";
import { plural } from "@/shared/lib/utils/plural";
import { TRIPS_METRIC, metricWords, type Metric } from "./dashboard-charts";
import { dashboardHref } from "./dashboard-href";
import { ChartKey, MetricChart } from "./PerformanceChart";

/** The one figure the bars carry. */
const TRIPS: Metric<TripSlot> = TRIPS_METRIC;
const ONLY_TRIPS = [TRIPS] as const;

/**
 * Trips (PORTALS 9.1), for a Dashboard with no money (Operations, or money
 * hidden): Luke's charters per month, counts only. The trips sailing in each
 * month around the picked one (a year's months, or each year for all time),
 * the period's bars gold. The same bars as Performance's Trips tab. A bar
 * opens its month or year.
 */
export function TripsPanel({ data }: { data: TripsVM }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  /** A bar's month or year, in the same region; the page keeps its scroll. */
  const open = (key: string) => {
    const pick = slotPeriod(key);
    startTransition(() => router.push(dashboardHref(pick, data.regionId), { scroll: false }));
  };

  return (
    <GlassPanel
      title="Trips"
      aside={
        <span className="text-[13px] tabular-nums text-muted-foreground">
          {plural(data.total, "trip")}
        </span>
      }
    >
      <div
        aria-busy={pending}
        className={cn("transition-opacity duration-300", pending && "opacity-60")}
      >
        {data.behind > 0 ? (
          <div className="pb-3">
            <FiguresBehind trips={data.behind} />
          </div>
        ) : null}
        <MetricChart
          series={data.series}
          metric={TRIPS}
          tooltipMetrics={ONLY_TRIPS}
          onOpen={open}
        />
        <ChartKey period={data.period} series={data.series} hint={null} />
        <ChartTable
          caption={`Trips by ${data.period.kind === "all" ? "year" : "month"} (${periodWords(data.period)})`}
          columns={["Period", "Trips"]}
          rows={data.series.map((s) => ({
            key: s.key,
            cells: [
              // Out of the tab order: the chart takes Enter on a bar.
              <Link key="open" href={dashboardHref(slotPeriod(s.key), data.regionId)} tabIndex={-1}>
                {s.label}
              </Link>,
              metricWords(TRIPS, s.trips),
            ],
          }))}
        />
      </div>
    </GlassPanel>
  );
}
