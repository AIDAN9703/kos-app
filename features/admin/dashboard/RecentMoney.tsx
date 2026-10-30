import Link from "next/link";
import type { RecentMoneyVM } from "@/features/reports/today.types";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";

/** Lines the side shows; phones show five. The rest are on Money. */
const SHOWN = 8;

/**
 * Recent money (PORTALS 9.1), Today's side column: payments in, refunds and
 * owner payouts out, newest first, with signed amounts and no icons. It's as
 * tall as its lines (eight, five on a phone), its own stack beside Needs you
 * and Next 7 days, and the list runs to the panel's foot.
 */
export function RecentMoney({ lines }: { lines: RecentMoneyVM }) {
  return (
    <GlassPanel
      title="Recent money"
      aside={
        <Button asChild variant="glass" size="pill-sm">
          <Link href="/admin/money">Open Money</Link>
        </Button>
      }
      flush={lines.length > 0}
    >
      {lines.length === 0 ? (
        <EmptyLine>No money has moved yet.</EmptyLine>
      ) : (
        <ul className="divide-y divide-glass-border border-t border-glass-border max-md:[&>li:nth-child(n+6)]:hidden">
          {lines.slice(0, SHOWN).map((l) => (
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
