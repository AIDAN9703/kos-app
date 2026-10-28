import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * An empty Today panel (Needs you, Next 7 days, Recent money): AdminEmptyState's
 * icon, title and line, smaller and without a box of its own, since it sits
 * inside the panel. `tone="ok"` greens the icon for "all done".
 */
export function PanelEmpty({
  icon: Icon,
  title,
  tone = "neutral",
  children,
  className,
}: {
  icon: LucideIcon;
  title: string;
  tone?: "neutral" | "ok";
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn("flex flex-col items-center justify-center px-4 py-8 text-center", className)}
    >
      <span
        className={cn(
          "mb-3 flex size-11 items-center justify-center rounded-2xl",
          tone === "ok" ? "bg-success-soft text-success" : "bg-glass-inset text-muted-foreground"
        )}
      >
        <Icon className="size-5" aria-hidden />
      </span>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {children ? (
        <p className="mt-1 max-w-xs text-[13px] text-muted-foreground">{children}</p>
      ) : null}
    </div>
  );
}
