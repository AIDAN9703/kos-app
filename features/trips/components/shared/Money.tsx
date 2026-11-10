import { formatCents } from "@/shared/money/cents";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * An amount in cents as dollars ("$1,234.50"), in tabular figures so amounts
 * line up in a column. Null is money the viewer may not see or that isn't set
 * yet: it shows "—", muted.
 */
export function Money({
  cents,
  showZeroCents = true,
  className,
}: {
  cents: number | null;
  showZeroCents?: boolean;
  className?: string;
}) {
  if (cents === null) {
    return <span className={cn("text-muted-foreground", className)}>—</span>;
  }
  const text = formatCents(cents, { showZeroCents });
  return <span className={cn("whitespace-nowrap tabular-nums", className)}>{text}</span>;
}
