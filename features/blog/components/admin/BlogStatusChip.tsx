import type { BlogStatus } from "@/features/blog/blog.types";
import { cn } from "@/shared/lib/utils/general-utils";

/** Each status in its own tone, in the admin's ring style (theme colors only). */
const STATUS_CHIP: Record<BlogStatus, { label: string; className: string }> = {
  PUBLISHED: { label: "Published", className: "bg-success-soft text-success ring-success/25" },
  SCHEDULED: { label: "Scheduled", className: "bg-info-soft text-info ring-info/25" },
  DRAFT: { label: "Draft", className: "bg-glass-strong text-foreground/85 ring-glass-border" },
  ARCHIVED: {
    label: "Archived",
    className: "bg-glass-inset text-muted-foreground ring-glass-border",
  },
};

export function BlogStatusChip({ status }: { status: BlogStatus }) {
  const chip = STATUS_CHIP[status];
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset",
        chip.className
      )}
    >
      {chip.label}
    </span>
  );
}
