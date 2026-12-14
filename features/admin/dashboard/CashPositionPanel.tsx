import Link from "next/link";
import { moneyTabHref } from "@/features/money/components/money-href";
import type { CashVM } from "@/features/reports/dashboard.types";
import { GlassFigure, GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCentsAsWholeDollars } from "@/shared/lib/utils/money-utils";
import { plural } from "@/shared/lib/utils/plural";

/**
 * Luke's ledger as it stands, every region's (PORTALS 9.1): guest money
 * held for trips not sailed yet, what of it already went to owners, what
 * should be on hand, and what guests still owe. The same figures as
 * Financials' Right now, which the link opens.
 */
export function CashPositionPanel({ data, allRegions }: { data: CashVM; allRegions: boolean }) {
  const figures = [
    {
      label: "Held for trips not sailed",
      value: formatCentsAsWholeDollars(data.heldCents),
      line:
        data.noBoatTrips > 0
          ? `Plus ${formatCentsAsWholeDollars(data.noBoatCents)} on ${plural(data.noBoatTrips, "trip")} with no boat`
          : undefined,
    },
    { label: "Already sent to owners", value: formatCentsAsWholeDollars(data.sentToOwnersCents) },
    { label: "Should be on hand", value: formatCentsAsWholeDollars(data.onHandCents) },
    {
      label: "Guests still owe",
      value: (
        <Link href={moneyTabHref("collect")} className="hover:underline">
          {formatCentsAsWholeDollars(data.guestsOweCents)}
        </Link>
      ),
    },
  ];
  return (
    <GlassPanel
      flush
      title="Cash position"
      aside={
        <RightNow
          href={`${moneyTabHref("financials")}#right-now`}
          label="Financials"
          allRegions={allRegions}
        />
      }
    >
      {/* Two by two, split by hairlines. */}
      <dl className="grid grid-cols-2 border-t border-glass-border">
        {figures.map((f, i) => (
          <GlassFigure
            key={f.label}
            label={f.label}
            value={f.value}
            line={f.line}
            className={cn(
              i % 2 === 0 && "border-r border-glass-border",
              i < 2 && "border-b border-glass-border"
            )}
          />
        ))}
      </dl>
    </GlassPanel>
  );
}

/**
 * The side panels' aside: they aren't the period's, they're as things stand,
 * and every region's, which they say when the page has a region picked.
 * Financials hides its Right now under a region, so the link opens it unscoped.
 */
export function RightNow({
  href,
  label,
  allRegions,
}: {
  href: string;
  label: string;
  allRegions: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-[13px] text-muted-foreground">
        {allRegions ? "Right now · All regions" : "Right now"}
      </span>
      <Button asChild variant="glass" size="pill-sm">
        <Link href={href}>{label}</Link>
      </Button>
    </div>
  );
}
