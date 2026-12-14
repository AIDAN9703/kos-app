import type { ReactNode } from "react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * The one empty state: a muted line in the panel the content would be in.
 * In a panel that holds other things (the Dashboard's blocks, a trip's crew), that's
 * `EmptyLine`; a list, a tab or a page with nothing in it at all is
 * `EmptyState`, the panel the list would be in. A panel with nothing to say
 * is hidden instead, and a list's pager hides at a count of 0.
 */

/**
 * One muted line where a panel's rows would be ("Nothing sails in the next
 * 30 days."), balanced so a wrapped line never leaves one word on its own.
 */
export function EmptyLine({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-sm text-balance text-muted-foreground", className)}>{children}</p>;
}

/**
 * An empty list, tab or page: its panel, titled with what's missing, the
 * line under it saying what fills it or what to try, and an optional
 * `action` (one button, the next step).
 */
export function EmptyState({
  title,
  children,
  action,
  className,
}: {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <GlassPanel title={title} className={className}>
      {children ? <EmptyLine>{children}</EmptyLine> : null}
      {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
    </GlassPanel>
  );
}
