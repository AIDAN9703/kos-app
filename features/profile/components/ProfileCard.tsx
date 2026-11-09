import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils/general-utils";
import { surface } from "./surface";

interface ProfileCardProps {
  /** The card's anchor (e.g. "pay" for /profile/trips/[id]#pay). */
  id?: string;
  title?: string;
  /** Right of the title: a chip, a count or a small link. */
  aside?: ReactNode;
  /** No padding around the content: rows that run edge to edge. */
  flush?: boolean;
  className?: string;
  children?: ReactNode;
}

/**
 * The guest side's white card: one surface, one padding, and a title row
 * (title left, aside right). Rows inside split with a hairline
 * (border-t border-slate-200/80); never another box inside it.
 */
export function ProfileCard({ id, title, aside, flush, className, children }: ProfileCardProps) {
  const titleId = id && title ? `${id}-title` : undefined;
  const hasHeader = Boolean(title || aside);

  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className={cn(
        surface,
        "scroll-mt-[calc(var(--header-h)+1.5rem)]",
        !flush && "p-5 sm:p-6",
        className
      )}
    >
      {hasHeader ? (
        <header
          className={cn(
            "flex items-center justify-between gap-3",
            flush ? "px-5 pb-4 pt-5 sm:px-6 sm:pt-6" : children ? "mb-4" : undefined
          )}
        >
          {title ? (
            <h2 id={titleId} className="text-base font-semibold text-primary">
              {title}
            </h2>
          ) : (
            <span />
          )}
          {aside ? <div className="shrink-0 text-[13px] text-slate-500">{aside}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}
