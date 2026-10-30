import type { ReactNode } from "react";
import Link from "next/link";
import { format, parse } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { teamToday } from "@/features/inquiries/components/inquiry-presentation";
import { RetryPill } from "@/shared/admin/components/RetryPill";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import type { LocalDate } from "@/shared/domain/local-time";

/**
 * The pieces Money's lists are built from: a group panel with its colored
 * dot, the list inside it (rows edge to edge, split by hairlines, running to
 * the panel's foot), a row, and a ring chip. On a phone a row stacks: what
 * it is and the amount on top, the details under it, the button full width
 * at the bottom. From lg it's one line: what, details, the action, and the
 * amount at the right edge, so amounts line up down the page.
 */

export const money = (cents: number) => formatCentsAsCurrency(cents);

/**
 * A local calendar date ("2026-11-08") as "Sun, Nov 8", with the year when
 * it isn't this year on the team's calendar ("Fri, Jan 1, 2027"), never the
 * server's clock; or another date-fns pattern.
 */
export function dayLabel(day: LocalDate, pattern?: string): string {
  const date = parse(day, "yyyy-MM-dd", new Date());
  if (pattern) return format(date, pattern);
  const thisYear = day.slice(0, 4) === teamToday(new Date()).slice(0, 4);
  return format(date, thisYear ? "EEE, MMM d" : "EEE, MMM d, yyyy");
}

type Tone = "bad" | "warn" | "ok" | "info" | "neutral";

const DOT: Record<Tone, string> = {
  bad: "bg-destructive shadow-[0_0_10px_var(--destructive)]",
  warn: "bg-warning",
  ok: "bg-success",
  info: "bg-info",
  neutral: "bg-muted-foreground",
};

const CHIP: Record<Tone, string> = {
  bad: "bg-destructive-soft text-destructive ring-destructive/40",
  warn: "bg-warning-soft text-warning ring-warning/40",
  ok: "bg-success-soft text-success ring-success/40",
  info: "bg-info-soft text-info ring-info/40",
  neutral: "bg-glass-strong text-foreground/85 ring-glass-border",
};

/** A panel title with its colored dot ("● Overdue"). */
export function DotTitle({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2.5">
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[tone])} />
      {children}
    </span>
  );
}

/**
 * The rows of a panel, edge to edge, split by hairlines. It sits last in a
 * `flush` GlassPanel: a hairline under the title, then rows that pad
 * themselves in and run to the panel's foot.
 */
export function MoneyList({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <ul className={cn("divide-y divide-glass-border border-t border-glass-border", className)}>
      {children}
    </ul>
  );
}

/** One group of rows in a glass panel, titled with a colored dot. */
export function MoneyGroup({
  title,
  tone,
  children,
}: {
  title: string;
  tone: Tone;
  children: ReactNode;
}) {
  return (
    <GlassPanel flush title={<DotTitle tone={tone}>{title}</DotTitle>}>
      <MoneyList>{children}</MoneyList>
    </GlassPanel>
  );
}

/** A state in words, as a small ring chip. */
export function MoneyChip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset",
        CHIP[tone]
      )}
    >
      {children}
    </span>
  );
}

/** A link inside a row's details (the trip), above the row's own link. */
export function RowLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="relative z-10 text-foreground/85 hover:text-foreground hover:underline"
    >
      {children}
    </Link>
  );
}

/** The round arrows that step a month back or on (the Report, the payroll list). */
export function MonthStep({
  href,
  label,
  dir,
}: {
  href: string;
  label: string;
  dir: "prev" | "next";
}) {
  return (
    <Button asChild variant="glass" size="icon-round">
      <Link href={href} aria-label={label}>
        {dir === "prev" ? <ChevronLeft /> : <ChevronRight />}
      </Link>
    </Button>
  );
}

/**
 * One row, inside a MoneyList. The whole row opens `href`; links and
 * buttons inside it sit above that link. `action` is the one thing to do (or
 * a note, like a release date), at most one gold button: the row's next
 * step. A row with nothing to do just opens its record. Without `href` (a
 * record the viewer can't open) it's text; `external` opens it in a new tab.
 */
export function MoneyRow({
  href,
  external,
  title,
  sub,
  meta,
  amountCents,
  action,
}: {
  href?: string;
  external?: boolean;
  title: ReactNode;
  sub?: ReactNode;
  meta?: ReactNode;
  amountCents?: number | null;
  action?: ReactNode;
}) {
  const titleClass =
    "text-[15px] font-semibold text-foreground outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring";
  return (
    <li
      className={cn(
        "relative grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2.5 px-5 py-3.5 transition-colors",
        href && "hover:bg-glass-inset",
        "lg:min-h-[68px] lg:grid-cols-[minmax(0,1fr)_minmax(0,17rem)_16rem_8rem] lg:items-center lg:gap-x-5 lg:py-3"
      )}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        {href && external ? (
          <a href={href} target="_blank" rel="noopener noreferrer" className={titleClass}>
            {title}
          </a>
        ) : href ? (
          <Link href={href} className={cn("truncate", titleClass)}>
            {title}
          </Link>
        ) : (
          <p className="truncate text-[15px] font-semibold text-foreground">{title}</p>
        )}
        {sub ? <p className="truncate text-[13px] text-muted-foreground">{sub}</p> : null}
      </div>
      {meta ? (
        <div className="col-span-2 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[13px] text-muted-foreground lg:col-span-1">
          {meta}
        </div>
      ) : (
        <span aria-hidden className="hidden lg:block" />
      )}
      <span className="col-start-2 row-start-1 text-right text-[15px] font-semibold tabular-nums text-foreground lg:col-start-4">
        {amountCents != null ? money(amountCents) : null}
      </span>
      {action ? (
        <div className="relative z-10 col-span-2 flex items-center gap-2 text-[13px] font-medium text-muted-foreground max-lg:[&>a]:flex-1 max-lg:[&>button]:flex-1 lg:col-span-1 lg:col-start-3 lg:row-start-1 lg:justify-end">
          {action}
        </div>
      ) : null}
    </li>
  );
}

/**
 * A tab that didn't load: Today's "Couldn't load this · Retry" pill, naming
 * what didn't load ("Couldn't load what guests owe"). Empty tabs use
 * EmptyState.
 */
export function MoneyNote({ children, retryHref }: { children: ReactNode; retryHref?: string }) {
  return (
    <GlassPanel>
      {retryHref ? (
        <RetryPill href={retryHref}>{children}</RetryPill>
      ) : (
        <p className="text-sm text-muted-foreground">{children}</p>
      )}
    </GlassPanel>
  );
}
