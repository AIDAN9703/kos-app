import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * The glass band at the top of every portal (admin, broker, owner, and the
 * owner's answer-link and invite pages): a hairline under it, a soft shadow,
 * the page area's side gutters, and the row inside capped at the page's max
 * width (1680px) so the logo lines up with the content. `className` lays out
 * the row (gaps, wrapping, a grid).
 */
export function TopBand({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <header className="shrink-0 border-b border-glass-border px-4 shadow-[0_18px_50px_-36px_rgb(0_0_0/0.85)] [background-image:linear-gradient(180deg,var(--glass),var(--glass-fade))] md:px-6 xl:px-12">
      <div
        className={cn(
          "mx-auto flex w-full max-w-[1680px] items-center py-3 lg:h-[72px] lg:py-0",
          className
        )}
      >
        {children}
      </div>
    </header>
  );
}
