import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * Where the row sits, the same frames as GlassPage's `width`, so the logo
 * lines up with the page under it:
 * - app: the admin and broker pages, the top bar's gutters around a row
 *   capped at 1680px.
 * - site: the owner pages, the website's container (1200px with its 16/32px
 *   padding inside).
 */
const WIDTHS = {
  app: { band: "px-4 md:px-6 xl:px-12", row: "max-w-[1680px]" },
  site: { band: "", row: "max-w-[1200px] px-4 sm:px-8" },
} as const;

/**
 * The band at the top of every portal (admin, broker, owner, and the owner's
 * answer-link and invite pages): a hairline under it, and the fill and
 * shadow from the theme (--bar, --bar-fade, --bar-shadow: glass with a soft
 * shadow in the admin theme, solid white in the owner's). The row inside is
 * 72px tall from lg. `className` lays out the row (gaps, wrapping), and can
 * move the 72px to a wider screen (the admin's seven pills: xl, PortalNav).
 */
export function TopBand({
  width = "app",
  className,
  children,
}: {
  width?: keyof typeof WIDTHS;
  className?: string;
  children: ReactNode;
}) {
  return (
    <header
      // globals.css finds the bar by this to keep it the same on the Marketing pages.
      data-slot="top-band"
      className={cn(
        "shrink-0 border-b border-glass-border shadow-(--bar-shadow) [background-image:linear-gradient(180deg,var(--bar),var(--bar-fade))]",
        WIDTHS[width].band
      )}
    >
      <div
        className={cn(
          "mx-auto flex w-full items-center py-3 lg:h-[72px] lg:py-0",
          WIDTHS[width].row,
          className
        )}
      >
        {children}
      </div>
    </header>
  );
}
