import type { PaymentStatus } from "@/shared/domain/values";
import { cn } from "@/shared/lib/utils/general-utils";
import { PAYMENT_STATUS_LABELS } from "../../trip-presentation";

/**
 * Paid is green and money owed back is red. A deposit is blue, a part
 * payment amber, and nothing paid or all refunded is neutral.
 */
const STATUS_TONES: Record<PaymentStatus, string> = {
  UNPAID: "bg-muted text-muted-foreground ring-border",
  PARTLY_PAID: "bg-warning/15 text-warning ring-warning/30",
  DEPOSIT_PAID: "bg-info/15 text-info ring-info/30",
  PAID: "bg-success/15 text-success ring-success/30",
  OVERPAID: "bg-destructive/15 text-destructive ring-destructive/30",
  PARTLY_REFUNDED: "bg-foreground/10 text-foreground ring-foreground/20",
  REFUNDED: "bg-muted text-muted-foreground ring-border",
};

/** A trip's payment status (shared/money paymentStatus) as a small chip. */
export function PaymentStatusBadge({
  status,
  className,
}: {
  status: PaymentStatus;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset",
        STATUS_TONES[status],
        className
      )}
    >
      {PAYMENT_STATUS_LABELS[status]}
    </span>
  );
}
