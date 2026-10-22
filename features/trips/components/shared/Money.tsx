import { formatCents } from "@/shared/money/cents";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * An amount in cents as dollars ("$1,234.50"), in tabular figures so amounts
 * line up in a column. Null is money the viewer may not see or that isn't set
 * yet: it shows `empty` ("—"), muted. `signed` puts a "+" on amounts above 0,
 * for money in and out side by side.
 */
export function Money({
  cents,
  showZeroCents = true,
  signed = false,
  empty = "—",
  className,
}: {
  cents: number | null;
  showZeroCents?: boolean;
  signed?: boolean;
  empty?: string;
  className?: string;
}) {
  if (cents === null) {
    return <span className={cn("text-muted-foreground", className)}>{empty}</span>;
  }
  const text = formatCents(cents, { showZeroCents });
  return (
    <span className={cn("whitespace-nowrap tabular-nums", className)}>
      {signed && cents > 0 ? `+${text}` : text}
    </span>
  );
}
