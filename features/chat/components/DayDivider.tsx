import { cn } from "@/shared/lib/utils/general-utils";

/**
 * A word between hairlines across a thread: the day its next lines were
 * posted ("Today", "Wed, Nov 5"), or, in gold (`fresh`), "New" before the
 * first line that was unread when the thread opened (`data-new`: opening
 * the thread scrolls to it).
 */
export function DayDivider({ children, fresh = false }: { children: string; fresh?: boolean }) {
  const rule = cn("h-px flex-1", fresh ? "bg-highlight" : "bg-border");
  return (
    <li
      data-new={fresh || undefined}
      className={cn(
        "flex items-center gap-3 text-xs font-semibold",
        fresh ? "text-highlight-strong" : "text-muted-foreground"
      )}
    >
      <span aria-hidden className={rule} />
      <span>{children}</span>
      <span aria-hidden className={rule} />
    </li>
  );
}
