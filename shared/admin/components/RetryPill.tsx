import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * "Couldn't load this · Retry": how a block that didn't load says so, the
 * same everywhere (Today's blocks, the bell, Money's tabs, a whole page that
 * failed in the admin or broker portal). `onRetry` reads
 * again in place; `href` goes back to the page. `children` names what didn't
 * load ("Couldn't load what guests owe").
 *
 * bg-muted is the glass inset inside a GlassPage and the plain muted fill in
 * a popover, so the pill reads on either.
 */
export function RetryPill({
  onRetry,
  href,
  children = "Couldn't load this",
  className,
}: {
  onRetry?: () => void;
  href?: string;
  children?: ReactNode;
  className?: string;
}) {
  const pillClass = cn(
    "inline-flex min-h-9 max-w-full items-center gap-1.5 self-start rounded-full bg-muted px-4 py-1.5 text-left text-sm text-muted-foreground transition-colors hover:text-foreground",
    className
  );
  const body = (
    <>
      <span className="min-w-0">{children} ·</span>
      <span className="shrink-0 font-semibold text-foreground">Retry</span>
    </>
  );
  return href ? (
    <Link href={href} className={pillClass}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onRetry} className={pillClass}>
      {body}
    </button>
  );
}
