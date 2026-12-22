import Link from "next/link";
import { moneyTabHref } from "@/features/money/components/money-href";
import { MoneyChip } from "@/features/money/components/MoneyRow";
import type { BrokersVM } from "@/features/reports/dashboard.types";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { ChartTable } from "@/shared/components/ui/chart";
import { periodPhrase } from "@/shared/domain/period";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCentsAsWholeDollars } from "@/shared/lib/utils/money-utils";

/** Name · bar · paid from sm; on a phone the name and paid, the bar under them full width. */
const COLUMNS = "grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_6rem]";

/**
 * Broker commissions (PORTALS 9.1): what each broker earned on the trips
 * sailing in the period, as ranked gold bars with the amount at the bar's
 * end, "est." while some of it is an estimate, and what they were paid in
 * the period beside it. Each row opens the broker.
 */
export function BrokerCommissionsPanel({ data }: { data: BrokersVM }) {
  const title = "Broker commissions";
  const aside = (
    <Button asChild variant="glass" size="pill-sm">
      <Link href={moneyTabHref("commissions")}>Commissions</Link>
    </Button>
  );

  if (data.rows.length === 0) {
    return (
      <GlassPanel title={title} aside={aside}>
        <EmptyLine>
          {data.period.kind === "all"
            ? "No commissions yet."
            : `${periodPhrase("No commissions", data.period)}.`}
        </EmptyLine>
      </GlassPanel>
    );
  }

  const most = Math.max(1, ...data.rows.map((r) => r.earnedCents));
  const money = formatCentsAsWholeDollars;

  return (
    <GlassPanel flush title={title} aside={aside}>
      <div className="border-t border-glass-border">
        <div
          aria-hidden
          className={cn(
            "grid gap-x-4 px-5 py-2.5 text-[13px] font-medium text-muted-foreground",
            COLUMNS
          )}
        >
          <span>Broker</span>
          <span className="max-sm:hidden">Earned</span>
          <span className="text-right">Paid</span>
        </div>
        <ul className="divide-y divide-glass-border border-t border-glass-border">
          {data.rows.map((r, i) => (
            <li
              key={r.brokerId}
              className={cn(
                "group relative grid items-center gap-x-4 gap-y-1.5 px-5 py-2.5 text-sm transition-colors hover:bg-glass-inset",
                COLUMNS
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Link
                  href={`/admin/directory/${r.brokerId}`}
                  className="min-w-0 truncate font-medium text-foreground outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
                >
                  {r.name}
                </Link>
                {r.estimated ? (
                  <span className="shrink-0">
                    <MoneyChip tone="neutral">est.</MoneyChip>
                  </span>
                ) : null}
              </span>
              {/* The bar runs in the space left of the amount's room, so the amount always fits after it. */}
              <span className="col-span-2 row-start-2 pr-20 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                <span className="relative flex h-3.5 items-center">
                  <span
                    aria-hidden
                    className="h-full rounded-r-[4px] bg-highlight opacity-90 transition-opacity group-hover:opacity-100 motion-safe:animate-bar-grow-x"
                    style={{
                      width: `${(Math.max(0, r.earnedCents) / most) * 100}%`,
                      animationDelay: `${i * 45}ms`,
                    }}
                  />
                  <span
                    className="absolute font-semibold whitespace-nowrap tabular-nums text-foreground"
                    style={{ left: `calc(${(Math.max(0, r.earnedCents) / most) * 100}% + 8px)` }}
                  >
                    {money(r.earnedCents)}
                  </span>
                </span>
              </span>
              <span className="col-start-2 row-start-1 text-right tabular-nums text-muted-foreground sm:col-start-3">
                {money(r.paidCents)}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <ChartTable
        caption={periodPhrase("Commission by broker", data.period)}
        columns={["Broker", "Earned", "Paid in the period"]}
        rows={data.rows.map((r) => ({
          key: r.brokerId,
          cells: [
            r.name,
            `${money(r.earnedCents)}${r.estimated ? " (estimate)" : ""}`,
            money(r.paidCents),
          ],
        }))}
      />
    </GlassPanel>
  );
}
