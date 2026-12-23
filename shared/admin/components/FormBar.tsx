import type { ReactNode } from "react";

/**
 * Where a page's bar sits: at the foot of the screen, over a strip of the canvas that reaches the
 * screen's edge, so nothing that scrolls past shows through or under it.
 */
export const FORM_BAR =
  "sticky bottom-0 z-30 mt-5 before:absolute before:inset-x-0 before:top-1/2 before:-bottom-4 before:bg-background md:before:-bottom-6";

/** The bar at the bottom of a form that fills a page: where the form stands, and its buttons. */
export function FormBar({
  status,
  children,
}: {
  /** What's missing, or whether it's saved. */
  status: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={FORM_BAR}>
      <div className="glass-panel relative flex flex-col gap-3 bg-glass-surface p-3 sm:flex-row sm:items-center sm:justify-between sm:pl-5">
        <div className="flex min-w-0 flex-col text-sm font-medium wrap-anywhere max-sm:px-2 max-sm:pt-1">
          {status}
        </div>
        <div className="flex shrink-0 gap-2 max-sm:*:flex-1">{children}</div>
      </div>
    </div>
  );
}
