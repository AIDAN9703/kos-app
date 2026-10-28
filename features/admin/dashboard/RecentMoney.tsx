import Link from "next/link";
import { Wallet } from "lucide-react";
import type { RecentMoneyVM } from "@/features/reports/today.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { PanelEmpty } from "./PanelEmpty";

/**
 * Recent money (PORTALS 9.1), the right rail: payments in, refunds and owner
 * payouts out, newest first, with signed amounts and no icons. It runs the
 * left column's height on wide screens and scrolls inside; tablets show ten
 * lines and phones five.
 */
export function RecentMoney({ lines, className }: { lines: RecentMoneyVM; className?: string }) {
  return (
    <GlassPanel
      title="Recent money"
      aside={
        <Button
          asChild
          variant="glass"
          className="h-9 rounded-full border-0 px-4 text-[13px] font-semibold"
        >
          <Link href="/admin/money">Open Money</Link>
        </Button>
      }
      className={cn("gap-4", className)}
    >
      {lines.length === 0 ? (
        <PanelEmpty icon={Wallet} title="No money has moved yet" className="flex-1" />
      ) : (
        <ul className="-mx-5 min-h-0 flex-1 divide-y divide-glass-border overflow-y-auto border-y border-glass-border max-xl:[&>li:nth-child(n+11)]:hidden max-md:[&>li:nth-child(n+6)]:hidden">
          {lines.map((l) => (
            <li key={l.id}>
              <Link
                href={`/admin/trips/${l.tripId}`}
                className="grid grid-cols-[52px_minmax(0,1fr)_auto] items-baseline gap-3 px-5 py-3 outline-none transition-colors hover:bg-glass-inset focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="text-[13px] tabular-nums text-muted-foreground">{l.date}</span>
                <span className="min-w-0">
                  {/* Two lines before it cuts off: a phone still reads "Paid outside the app". */}
                  <span className="line-clamp-2 text-sm font-semibold text-foreground">
                    {l.label}
                  </span>
                  <span className="block truncate text-[13px] text-muted-foreground">
                    {l.detail}
                  </span>
                </span>
                <span
                  className={cn(
                    "text-right text-sm font-semibold tabular-nums",
                    l.incoming ? "text-success" : "text-foreground"
                  )}
                >
                  {l.amount}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </GlassPanel>
  );
}
