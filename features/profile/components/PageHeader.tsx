import type { ReactNode } from "react";

interface PageHeaderProps {
  title: string;
  description?: string;
  /** Left of the title, e.g. the guest's monogram on the overview. */
  leading?: ReactNode;
  /** Right-aligned action, e.g. a button; under the title on phones. */
  action?: ReactNode;
}

/** Consistent page opener for every profile page. */
export function PageHeader({ title, description, leading, action }: PageHeaderProps) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-4">
        {leading}
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-primary sm:text-3xl">{title}</h1>
          {description ? (
            <p className="mt-1.5 text-[15px] leading-7 text-slate-600">{description}</p>
          ) : null}
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  );
}
