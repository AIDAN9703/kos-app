import type { ReactNode } from "react";
import { Card } from "@/shared/components/ui/card";
import { cn } from "@/shared/lib/utils/general-utils";

interface ProfileCardProps {
  /** The block's anchor (e.g. "pay" for /profile/trips/[id]#pay). */
  id?: string;
  title?: string;
  /** Right of the title: a tag, a count or a small link. */
  aside?: ReactNode;
  /**
   * "section" (the default): a plain titled block in the page's flow, no box.
   * "card": a Card, for a real object only (the price, a booking summary).
   */
  variant?: "section" | "card";
  /** A card with no padding: rows that run edge to edge. */
  flush?: boolean;
  /** Layout only. */
  className?: string;
  children?: ReactNode;
}

/**
 * A titled block of the guest side: the title (18px semibold) with an
 * optional aside, then the content. Rows inside split with a hairline
 * (divide-y divide-border); never a card inside a card.
 */
export function ProfileCard({
  id,
  title,
  aside,
  variant = "section",
  flush = false,
  className,
  children,
}: ProfileCardProps) {
  const titleId = id && title ? `${id}-title` : undefined;
  const card = variant === "card";
  const header =
    title || aside ? (
      <header
        className={cn(
          "flex items-center justify-between gap-3",
          card && flush ? "px-6 pb-4 pt-6" : children ? "mb-4" : undefined
        )}
      >
        {title ? (
          <h2 id={titleId} className="text-lead font-semibold">
            {title}
          </h2>
        ) : (
          <span />
        )}
        {aside ? <div className="shrink-0 text-meta text-muted-foreground">{aside}</div> : null}
      </header>
    ) : null;
  const anchor = "scroll-mt-[calc(var(--header-h)+1.5rem)]";

  if (!card) {
    return (
      <section id={id} aria-labelledby={titleId} className={cn(anchor, className)}>
        {header}
        {children}
      </section>
    );
  }
  return (
    <Card
      id={id}
      role={titleId ? "region" : undefined}
      aria-labelledby={titleId}
      className={cn(anchor, flush ? "overflow-hidden p-0" : "p-6", className)}
    >
      {header}
      {children}
    </Card>
  );
}
