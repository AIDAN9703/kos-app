import type { ReactNode } from "react";

interface PageHeaderProps {
  title: string;
  description?: string;
  /** Right-aligned action, e.g. a button; under the title on phones. */
  action?: ReactNode;
}

/** Every profile page opens the same way: the title, a line under it, and at most one action. */
export function PageHeader({ title, description, action }: PageHeaderProps) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-display font-semibold">{title}</h1>
        {description ? <p className="mt-2 text-body text-muted-foreground">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  );
}
