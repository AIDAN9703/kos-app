"use client";

import { useState } from "react";
import Link from "next/link";
import { moneyTabHref } from "@/features/money/components/money-href";
import type { PerformanceVM } from "@/features/reports/dashboard.types";
import { GlassFigure } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { periodPhrase } from "@/shared/domain/period";
import { cn } from "@/shared/lib/utils/general-utils";
import { metricWords, paymentParts, shareWords, type PaymentPart } from "./dashboard-charts";

/** Luke's month block, under Performance's chart (PerformancePanel). */

/** Paid in gold, what trips ahead owe in a plain tone, what sailed trips owe (overdue) in amber. */
const PART_FILL: Record<PaymentPart["key"], string> = {
  paid: "bg-highlight",
  ahead: "bg-chart-other",
  sailed: "bg-warning",
};

/** Hairlines between the five: Total across the top then two by two; one row once the panel is 44rem wide. */
const FIGURE_LINES = [
  "@max-[44rem]:col-span-2 @max-[44rem]:border-b @[44rem]:border-r",
  "border-r @max-[44rem]:border-b",
  "@max-[44rem]:border-b @[44rem]:border-r",
  "border-r",
  "",
] as const;

/**
 * What the period's trips come to and what their guests paid, with the
 * balance split into trips still to sail and trips that sailed. The thin
 * bar is paid, ahead and sailed, a swatch tying each part to its figure;
 * pointing at a part lights its figure.
 */
export function GuestPayments({ data }: { data: PerformanceVM }) {
  const [hot, setHot] = useState<PaymentPart["key"] | null>(null);
  const p = data.payments;
  const money = (cents: number) => metricWords({ money: true }, cents);
  const drawn = paymentParts(p).filter((part) => part.cents > 0);
  const figures: { label: string; cents: number; part?: PaymentPart["key"] }[] = [
    { label: "Total", cents: p.totalCents },
    { label: "Paid", cents: p.paidCents, part: "paid" },
    { label: "Balance", cents: p.balanceCents },
    { label: "Due on trips ahead", cents: p.aheadBalanceCents, part: "ahead" },
    { label: "Owed on sailed trips", cents: p.sailedBalanceCents, part: "sailed" },
  ];

  return (
    <div className="border-t border-glass-border">
      <div className="flex items-center justify-between gap-3 px-5 pt-4">
        <h3 className="text-[13px] font-semibold text-foreground">
          {periodPhrase("Guest payments", data.period)}
        </h3>
        <Button asChild variant="glass" size="pill-sm">
          <Link href={moneyTabHref("collect")}>To collect</Link>
        </Button>
      </div>
      <div className="px-5 pt-3">
        {/* A 2px gap between parts; an empty track when nothing is booked. */}
        <div
          role="img"
          aria-label={
            drawn.length === 0
              ? "Nothing booked"
              : drawn.map((d) => `${d.label} ${money(d.cents)}, ${shareWords(d.share)}`).join("; ")
          }
          onMouseLeave={() => setHot(null)}
          className={cn("flex h-2 gap-0.5", drawn.length === 0 && "rounded-full bg-glass-inset")}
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
      </div>
      <dl className="mt-1 grid grid-cols-2 @[44rem]:grid-cols-5">
        {figures.map((f, i) => (
          <GlassFigure
            key={f.label}
            label={
              <span className="flex items-center gap-1.5">
                {f.part ? (
                  <span
                    aria-hidden
                    className={cn("size-2 shrink-0 rounded-[3px]", PART_FILL[f.part])}
                  />
                ) : null}
                {f.label}
              </span>
            }
            value={money(f.cents)}
            className={cn(
              // A label that wraps keeps its value on the row's line.
              "justify-between border-glass-border transition-colors duration-200",
              FIGURE_LINES[i],
              f.part && hot === f.part && "bg-glass-inset"
            )}
          />
        ))}
      </dl>
    </div>
  );
}
