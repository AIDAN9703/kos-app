"use client";

import { useState } from "react";
import Link from "next/link";
import { moneyTabHref } from "@/features/money/components/money-href";
import type { PerformanceVM } from "@/features/reports/dashboard.types";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { metricWords, paymentParts, shareWords, type PaymentPart } from "./dashboard-charts";

/** Luke's month block, beside Performance's chart (PerformancePanel). */

/** Paid in gold, what trips ahead owe in a plain tone, what sailed trips owe (overdue) in amber. */
const PART_FILL: Record<PaymentPart["key"], string> = {
  paid: "bg-highlight",
  ahead: "bg-chart-other",
  sailed: "bg-warning",
};

/**
 * What the period's trips come to and what their guests paid, as a short
 * ledger: Total, Paid, then the Balance with its two parts under it (trips
 * still to sail, trips that sailed). The thin bar is paid, ahead and sailed,
 * a swatch tying each part to its line; pointing at a part lights its line.
 */
export function GuestPayments({ data }: { data: PerformanceVM }) {
  const [hot, setHot] = useState<PaymentPart["key"] | null>(null);
  const p = data.payments;
  const money = (cents: number) => metricWords({ money: true }, cents);
  const drawn = paymentParts(p).filter((part) => part.cents > 0);
  const lines: {
    label: string;
    cents: number;
    part?: PaymentPart["key"];
    /** A part of the Balance: set in under it. */
    under?: boolean;
    strong?: boolean;
  }[] = [
    { label: "Total", cents: p.totalCents, strong: true },
    { label: "Paid", cents: p.paidCents, part: "paid" },
    { label: "Balance", cents: p.balanceCents, strong: true },
    { label: "Due on trips ahead", cents: p.aheadBalanceCents, part: "ahead", under: true },
    { label: "Owed on sailed trips", cents: p.sailedBalanceCents, part: "sailed", under: true },
  ];

  return (
    <div className="flex flex-col gap-4 px-5 pt-4 pb-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-semibold text-foreground">Guest payments</h3>
        <Button asChild variant="glass" size="pill-sm">
          <Link href={moneyTabHref("collect")}>To collect</Link>
        </Button>
      </div>
      {/* A 2px gap between parts; an empty track when nothing is booked. */}
      <div
        role="img"
        aria-label={
          drawn.length === 0
            ? "Nothing booked"
            : drawn.map((d) => `${d.label} ${money(d.cents)}, ${shareWords(d.share)}`).join("; ")
        }
        onMouseLeave={() => setHot(null)}
        className={cn("flex h-2.5 gap-0.5", drawn.length === 0 && "rounded-full bg-glass-inset")}
      >
        {drawn.map((part, i) => (
          <span
            key={part.key}
            onMouseEnter={() => setHot(part.key)}
            className={cn(
              "h-full min-w-1 basis-0 rounded-full transition-opacity duration-200 motion-safe:animate-bar-grow-x",
              PART_FILL[part.key],
              hot !== null && hot !== part.key && "opacity-40"
            )}
            style={{ flexGrow: part.share, animationDelay: `${200 + i * 120}ms` }}
          />
        ))}
      </div>
      <dl className="-mx-2 grid gap-px text-sm">
        {lines.map((l) => (
          <div
            key={l.label}
            className={cn(
              "flex items-baseline justify-between gap-4 rounded-lg px-2 py-1.5 transition-colors duration-200",
              l.under && "pl-5",
              l.part && hot === l.part && "bg-glass-inset"
            )}
          >
            <dt
              className={cn(
                "flex min-w-0 items-center gap-2",
                l.strong ? "font-medium text-foreground" : "text-muted-foreground"
              )}
            >
              {l.part ? (
                <span
                  aria-hidden
                  className={cn("size-2 shrink-0 rounded-[3px]", PART_FILL[l.part])}
                />
              ) : null}
              {l.label}
            </dt>
            <dd
              className={cn(
                "tabular-nums",
                l.strong ? "font-semibold text-foreground" : "text-foreground/85"
              )}
            >
              {money(l.cents)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
