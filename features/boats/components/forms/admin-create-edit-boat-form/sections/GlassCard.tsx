import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * The boat form's sections as glass panels: the same names as the ui Card
 * pieces, so each section only swaps its import. Sizes are fixed here, so the
 * sections read like the rest of the glass admin.
 */

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("glass-panel flex min-w-0 flex-col gap-4 p-5 md:p-6", className)}>{children}</section>;
}

export function CardHeader({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-1", className)}>{children}</div>;
}

export function CardTitle({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <h2 className={cn(className, "flex items-center gap-2 text-[15px] font-semibold tracking-tight text-foreground [&_svg]:text-muted-foreground")}>
      {children}
    </h2>
  );
}

export function CardDescription({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-xs text-muted-foreground", className)}>{children}</p>;
}

export function CardContent({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("min-w-0", className)}>{children}</div>;
}
