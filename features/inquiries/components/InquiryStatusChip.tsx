import type { InquiryStatus } from "@/shared/domain/values";
import { cn } from "@/shared/lib/utils/general-utils";
import { INQUIRY_STATUS_LABELS } from "./inquiry-presentation";

/**
 * An inquiry's status as a small neutral chip. New ones read brightest (they
 * wait on staff); finished ones fade back.
 */
export function InquiryStatusChip({ status, className }: { status: InquiryStatus; className?: string }) {
  const done = status === "CONVERTED" || status === "CLOSED";
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset",
        done
          ? "bg-transparent text-muted-foreground ring-glass-border"
          : "bg-glass-strong text-foreground ring-glass-border",
        className
      )}
    >
      {INQUIRY_STATUS_LABELS[status]}
    </span>
  );
}
