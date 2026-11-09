import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils/general-utils";
import { surface } from "../surface";

interface SettingsSectionProps {
  /** Anchor target, so links like /profile/settings#personal land here. */
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
}

/**
 * One group of account rows as a card: heading on the left, rows on the
 * right (stacked on phones). The rows draw their own hairlines; the card's
 * edge stands in for the first one's padding and the last one's line.
 */
export function SettingsSection({ id, title, description, children }: SettingsSectionProps) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className={cn(
        surface,
        "grid scroll-mt-[calc(var(--header-h)+1.5rem)] gap-4 p-5 sm:p-6 md:grid-cols-[220px_minmax(0,1fr)] md:gap-10"
      )}
    >
      <div>
        <h2 id={`${id}-heading`} className="text-lg font-semibold text-primary">
          {title}
        </h2>
        {description ? (
          <p className="mt-1 text-sm leading-6 text-slate-500">{description}</p>
        ) : null}
      </div>
      <div className="-my-4 min-w-0 [&>*:last-child]:border-b-0">{children}</div>
    </section>
  );
}
