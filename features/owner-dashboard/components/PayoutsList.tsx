import { GlassPanel } from "@/shared/admin/components/glass";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import { cn, formatDate } from "@/shared/lib/utils/general-utils";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import type { MyPayoutsVM, OwnerPayoutRow } from "../owner.types";
import { CHIP_TONE_CLASSES } from "./CharterList";

const SHOWN = 8;

const METHOD: Record<OwnerPayoutRow["method"], string> = {
  STRIPE: "Direct deposit",
  ZELLE: "Zelle",
  OUTSIDE_APP: "Paid before the app",
};

function statusChip(p: OwnerPayoutRow): { label: string; className: string } {
  if (p.isCorrection) return { label: "Correction", className: CHIP_TONE_CLASSES.muted };
  switch (p.status) {
    case "PAID":
      return { label: "Paid", className: CHIP_TONE_CLASSES.success };
    case "HELD":
      return { label: "In your Stripe", className: CHIP_TONE_CLASSES.info };
    case "PENDING":
      return { label: "On its way", className: CHIP_TONE_CLASSES.info };
    case "REVERSED":
      return { label: "Returned to KOS", className: CHIP_TONE_CLASSES.muted };
    default:
      return { label: "—", className: CHIP_TONE_CLASSES.muted };
  }
}

/**
 * Every payout KOS sent the owner, newest first, with the trip it was for.
 * A payout recorded by mistake shows its correction beside it: nothing is
 * ever deleted.
 */
export function PayoutsList({ payouts, className }: { payouts: MyPayoutsVM; className?: string }) {
  const rows = payouts.history.slice(0, SHOWN);
  return (
    <GlassPanel
      title="Payouts"
      className={className}
      aside={
        payouts.heldCents > 0 ? (
          <span className="text-xs text-muted-foreground">
            {formatCentsAsCurrency(payouts.heldCents, { showCents: false })} in your Stripe
          </span>
        ) : null
      }
    >
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing paid yet. Each payout shows here with the charter it was for.
        </p>
      ) : (
        <ul className="-mx-5 -mb-5 divide-y divide-glass-border border-t border-glass-border">
          {rows.map((p) => {
            const chip = statusChip(p);
            return (
              <li key={p.id} className="flex items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">
                    {p.boatName}, {formatBoatLocal(p.tripStartsAt, p.timezone, "MMM d")}
                  </p>
                  <p className="truncate text-xs text-muted-foreground tabular-nums">
                    {[formatDate(p.at), METHOD[p.method], p.tripRef].join(" · ")}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="text-sm font-semibold text-foreground tabular-nums">
                    {formatCentsAsCurrency(p.amountCents)}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ring-1 ring-inset",
                      chip.className
                    )}
                  >
                    {chip.label}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </GlassPanel>
  );
}
