import type { ReactNode } from "react";

interface SettingsSectionProps {
  /** Anchor target, so links like /profile/settings#personal land here. */
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
}

/**
 * One group of account rows, flat on the page under a hairline: the heading
 * on the left, the rows on the right (stacked on phones). The rows draw
 * their own hairlines; the last one leaves its off.
 */
export function SettingsSection({ id, title, description, children }: SettingsSectionProps) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="grid scroll-mt-[calc(var(--header-h)+1.5rem)] gap-4 border-t border-border pt-8 md:grid-cols-[220px_minmax(0,1fr)] md:gap-10"
    >
      <div>
        <h2 id={`${id}-heading`} className="text-lead font-semibold">
          {title}
        </h2>
        {description ? <p className="mt-1 text-meta text-muted-foreground">{description}</p> : null}
      </div>
      <div className="-mt-4 min-w-0 [&>*:last-child]:border-b-0">{children}</div>
    </section>
  );
}
