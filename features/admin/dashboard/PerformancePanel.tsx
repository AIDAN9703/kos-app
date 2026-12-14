"use client";

import { useId, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { financialsHref } from "@/features/money/components/money-href";
import { useRovingIndex } from "@/features/admin/hooks/useRovingIndex";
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
import { GuestPayments } from "./GuestPayments";
import { ChartKey, MetricChart } from "./PerformanceChart";

/**
 * Performance (PORTALS 9.1): the period's GMV, Expenses, Revenue and trips
 * as four tabs over one column chart of the picked one, then Luke's month
 * block of what guests paid. A bar opens its month or year.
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
        <MetricTabs
          totals={data.totals}
          active={metric.key}
          onPick={setMetricKey}
          idOf={(key) => `${ids}-${key}`}
          panelId={`${ids}-chart`}
        />
        <div
          role="tabpanel"
          id={`${ids}-chart`}
          aria-labelledby={`${ids}-${metric.key}`}
          className="px-5 pt-4 pb-3"
        >
          <MetricChart series={data.series} metric={metric} onOpen={open} />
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
        <GuestPayments data={data} />
      </div>
    </GlassPanel>
  );
}

// ── The tabs ────────────────────────────────────────────────────────────────

/** Hairlines between the tabs: two by two, four across once the panel is 44rem wide. */
const TAB_LINES = [
  "border-r @max-[44rem]:border-b",
  "@max-[44rem]:border-b @[44rem]:border-r",
  "border-r",
  "",
] as const;

/** One tab stop; the arrows, Home and End move along the four and pick as they go. */
function MetricTabs({
  totals,
  active,
  onPick,
  idOf,
  panelId,
}: {
  totals: DashboardTotals;
  active: MetricKey;
  onPick: (key: MetricKey) => void;
  idOf: (key: MetricKey) => string;
  panelId: string;
}) {
  const roving = useRovingIndex(METRICS.length, {
    wrap: true,
    initial: METRICS.findIndex((m) => m.key === active),
    onMove: (i) => onPick(METRICS[i].key),
  });

  return (
    <div
      role="tablist"
      aria-label="Figure shown in the chart"
      onKeyDown={roving.onKeyDown}
      className="grid grid-cols-2 border-y border-glass-border @[44rem]:grid-cols-4"
    >
      {METRICS.map((m, i) => {
        const on = m.key === active;
        return (
          <button
            key={m.key}
            ref={roving.refFor(i)}
            type="button"
            role="tab"
            id={idOf(m.key)}
            aria-selected={on}
            aria-controls={panelId}
            tabIndex={on ? 0 : -1}
            onClick={() => {
              roving.setIndex(i);
              onPick(m.key);
            }}
            className={cn(
              "group relative flex w-full min-w-0 flex-col items-start gap-1.5 border-glass-border px-5 pt-3.5 pb-4 text-left outline-none transition-colors",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              TAB_LINES[i],
              on ? "bg-glass-inset" : "hover:bg-glass-inset"
            )}
          >
            {/* The gold rule, over the hairline above. */}
            <span
              aria-hidden
              className={cn(
                "absolute inset-x-0 -top-px h-0.5 bg-highlight transition-transform duration-300 ease-out",
                on ? "scale-x-100" : "scale-x-0"
              )}
            />
            <span
              className={cn(
                "text-[13px] font-medium transition-colors",
                on ? "text-foreground" : "text-muted-foreground group-hover:text-foreground/85"
              )}
            >
              {m.label}
            </span>
            {/* Sized to the tab: "$412,300" fits from 24px two by two to 30px on a wide panel. */}
            <span
              className={cn(
                "text-2xl leading-none font-semibold tracking-tight whitespace-nowrap transition-colors @[44rem]:text-[26px] @[56rem]:text-[30px]",
                on ? "text-foreground" : "text-foreground/55 group-hover:text-foreground/80"
              )}
            >
              {metricWords(m, m.total(totals))}
            </span>
          </button>
        );
      })}
    </div>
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
