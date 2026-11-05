import { PAID_LABELS, type PaidState } from "@/features/pipeline/domain/row-words";
import { cn } from "@/shared/lib/utils/general-utils";

const PAID_DOT: Record<PaidState, string> = {
  UNPAID: "bg-muted-foreground",
  DEPOSIT: "bg-info",
  PAID: "bg-success",
  OVERDUE: "bg-destructive",
  REFUNDED: "bg-muted-foreground/60",
};

/**
 * Whether the guest has paid: the Trips list's Paid column, a word with its
 * dot. A broker's Clients shows the same.
 */
export function PaidView({ paid }: { paid: PaidState | null }) {
  if (!paid) return <span className="text-sm text-muted-foreground">—</span>;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 whitespace-nowrap text-sm",
        // The theme's red is too dark for words on a washed row: a lighter red.
        paid === "OVERDUE" ? "font-semibold text-red-300" : "text-foreground"
      )}
    >
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", PAID_DOT[paid])} />
      {PAID_LABELS[paid]}
    </span>
  );
}
