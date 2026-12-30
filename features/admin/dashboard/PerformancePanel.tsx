"use client";

import { useId, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { financialsHref } from "@/features/money/components/money-href";
import { FiguresBehind } from "@/features/money/components/MoneyRow";
import { EXPENSE_LABELS } from "@/features/money/domain/financials";
import type { DashboardTotals, PerformanceVM } from "@/features/reports/dashboard.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { ChartTable } from "@/shared/components/ui/chart";
import { InfoHint } from "@/shared/components/ui/info-hint";
import { periodWords, slotPeriod } from "@/shared/domain/period";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCentsAsWholeDollars } from "@/shared/lib/utils/money-utils";
import { METRICS, metricWords, type MetricKey } from "./dashboard-charts";
import { dashboardHref } from "./dashboard-href";
import { FigureTabs } from "./FigureTabs";
import { GuestPayments } from "./GuestPayments";
import { ChartKey, MetricChart } from "./PerformanceChart";

/**
 * Performance (PORTALS 9.1): the period's GMV, Expenses, Revenue and trips
 * as four tiles over one column chart of the picked one, with Luke's month
 * block of what guests paid beside the chart (under it on a narrow panel).
 * A bar opens its month or year.
 */
export function PerformancePanel({ data }: { data: PerformanceVM }) {
  const [metricKey, setMetricKey] = useState<MetricKey>("gmv");
  const metric = METRICS.find((m) => m.key === metricKey) ?? METRICS[0];
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const ids = useId();

  /** A bar's month or year, in the same region; the page keeps its scroll. */
  const open = (key: string) => {
    const pick = slotPeriod(key);
    startTransition(() => router.push(dashboardHref(pick, data.regionId), { scroll: false }));
  };

  const aside =
    data.companyTakeCents !== null ? (
      <Button asChild variant="glass" size="pill-sm">
        <Link href={financialsHref(data.period)}>
          <span className="text-muted-foreground">Company take</span>
          <span className="font-semibold">{formatCentsAsWholeDollars(data.companyTakeCents)}</span>
        </Link>
      </Button>
    ) : null;

  return (
    <GlassPanel flush title="Performance" aside={aside}>
      {/* A container, so the tabs and figures lay out by the panel's width, not the page's. */}
      <div
        aria-busy={pending}
        className={cn("@container transition-opacity duration-300", pending && "opacity-60")}
      >
        {data.behind > 0 ? (
          <div className="px-5 pb-3">
            <FiguresBehind trips={data.behind} />
          </div>
        ) : null}
        <FigureTabs
          label="Figure shown in the chart"
          tabs={METRICS.map((m) => ({
            key: m.key,
            label: m.label,
            figure: metricWords(m, m.total(data.totals)),
          }))}
          active={metric.key}
          onPick={setMetricKey}
          idOf={(key) => `${ids}-${key}`}
          panelId={`${ids}-chart`}
        />
        {/* The chart, with the guests' payments beside it once the panel is 60rem wide. */}
        <div className="mt-4 grid border-t border-glass-border @[60rem]:grid-cols-[minmax(0,1fr)_22rem]">
          <div
            role="tabpanel"
            id={`${ids}-chart`}
            aria-labelledby={`${ids}-${metric.key}`}
            className="min-w-0 px-5 pt-5 pb-4"
          >
            <MetricChart
              series={data.series}
              metric={metric}
              tooltipMetrics={METRICS}
              onOpen={open}
            />
            <ChartKey
              period={data.period}
              series={data.series}
              hint={metric.key === "expenses" ? <ExpensesHint totals={data.totals} /> : null}
            />
            <ChartTable
              caption={`Performance by ${data.period.kind === "all" ? "year" : "month"} (${periodWords(data.period)})`}
              columns={["Period", ...METRICS.map((m) => m.label)]}
              rows={data.series.map((s) => ({
                key: s.key,
                cells: [
                  // Out of the tab order: the chart takes Enter on a bar.
                  <Link
                    key="open"
                    href={dashboardHref(slotPeriod(s.key), data.regionId)}
                    tabIndex={-1}
                  >
                    {s.label}
                  </Link>,
                  ...METRICS.map((m) => metricWords(m, m.of(s))),
                ],
              }))}
            />
          </div>
          <div className="min-w-0 border-glass-border @max-[60rem]:border-t @[60rem]:border-l">
            <GuestPayments data={data} />
          </div>
        </div>
      </div>
    </GlassPanel>
  );
}

/** What Expenses is made of, with the amounts; "Other" only if the parts fall short of it. */
function ExpensesHint({ totals: t }: { totals: DashboardTotals }) {
  const parts = [
    { label: EXPENSE_LABELS.tax, cents: t.taxCents },
    { label: EXPENSE_LABELS.ownerPay, cents: t.ownerPayCents },
    { label: EXPENSE_LABELS.captains, cents: t.captainCostCents },
    { label: EXPENSE_LABELS.addOns, cents: t.addOnCostCents },
    { label: "Trip costs", cents: t.tripCostCents },
    { label: EXPENSE_LABELS.commissions, cents: t.commissionCents },
    { label: EXPENSE_LABELS.stripeFees, cents: t.stripeFeesCents },
  ];
  const other = t.expensesCents - parts.reduce((sum, p) => sum + p.cents, 0);
  if (other !== 0) parts.push({ label: "Other", cents: other });
  return (
    <InfoHint label="What Expenses is made of">
      <div className="grid gap-1.5 py-0.5 text-[13px]">
        <p className="font-medium">GMV less KOS net</p>
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1">
          {parts.map((p) => (
            <div key={p.label} className="contents">
              <dt className="text-muted-foreground">{p.label}</dt>
              <dd className="text-right tabular-nums">{formatCentsAsWholeDollars(p.cents)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </InfoHint>
  );
}
