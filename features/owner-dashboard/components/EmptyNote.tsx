import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * What an owner panel or list shows when there's nothing in it yet: a quiet
 * icon and one line, centered, so it reads as meant to be empty, not broken.
 */
export function EmptyNote({
  icon: Icon,
  children,
  className,
}: {
  icon: LucideIcon;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-3 px-5 py-10 text-center", className)}>
      <span
        aria-hidden
        className="grid size-11 place-items-center rounded-full bg-glass-strong text-muted-foreground"
      >
        <Icon className="size-5" />
      </span>
      <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">{children}</p>
    </div>
  );
}
