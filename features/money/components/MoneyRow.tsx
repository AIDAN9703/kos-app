import type { ReactNode } from "react";
import Link from "next/link";
import { format, parse } from "date-fns";
import { GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import type { LocalDate } from "@/shared/domain/local-time";

/**
 * The pieces Money's lists are built from: a group panel with its colored
 * dot, a row, and a ring chip. On a phone a row is a card: what it is and the
 * amount on top, the details under it, the button full width at the bottom.
 * From lg it's one line: what, details, amount, action.
 */

export const money = (cents: number) => formatCentsAsCurrency(cents);

/** A local calendar date ("2026-11-08") as "Sun Nov 8" (or another date-fns pattern). */
export function dayLabel(day: LocalDate, pattern = "EEE MMM d"): string {
  return format(parse(day, "yyyy-MM-dd", new Date()), pattern);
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
    <GlassPanel
      className="gap-4 p-4 sm:p-6"
      title={
        <span className="flex items-center gap-2.5 px-1 text-base">
          <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[tone])} />
          {title}
        </span>
      }
    >
      <ul className="flex flex-col gap-2">{children}</ul>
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
    <Link href={href} className="relative z-10 text-foreground/80 hover:text-foreground hover:underline">
      {children}
    </Link>
  );
}

/**
 * One row. The whole row opens `href`; links and buttons inside it sit above
 * that link. `action` is the one thing to do (or a note, like a release
 * date); a row with nothing to do just opens its record. Without `href`
 * (a record the viewer can't open) it's text; `external` opens it in a new tab.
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
  return (
    <li
      className={cn(
        "relative grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2.5 rounded-2xl bg-glass-inset px-4 py-3 transition-colors",
        href && "hover:bg-glass-strong",
        "lg:min-h-[72px] lg:grid-cols-[minmax(0,1fr)_minmax(0,17rem)_7rem_16rem] lg:items-center lg:gap-x-5 lg:py-2.5 lg:pl-[18px] lg:pr-3"
      )}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        {href && external ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[15px] font-semibold text-foreground after:absolute after:inset-0 after:rounded-2xl"
          >
            {title}
          </a>
        ) : href ? (
          <Link
            href={href}
            className="truncate text-[15px] font-semibold text-foreground after:absolute after:inset-0 after:rounded-2xl"
          >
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
      <span className="col-start-2 row-start-1 text-right text-[15px] font-semibold tabular-nums text-foreground lg:col-start-auto lg:row-start-auto">
        {amountCents != null ? money(amountCents) : null}
      </span>
      {action ? (
        <div className="relative z-10 col-span-2 flex items-center gap-2 text-[13px] font-medium text-muted-foreground max-lg:[&>a]:flex-1 max-lg:[&>button]:flex-1 lg:col-span-1 lg:justify-end">
          {action}
        </div>
      ) : null}
    </li>
  );
}

/** A tab's empty or failed state: one sentence, and Retry when it failed. */
export function MoneyNote({ children, retryHref }: { children: ReactNode; retryHref?: string }) {
  return (
    <GlassPanel className="flex-row flex-wrap items-center justify-between gap-3 px-6 py-5">
      <p className="text-sm text-muted-foreground">{children}</p>
      {retryHref ? (
        <Link
          href={retryHref}
          className="inline-flex h-9 items-center rounded-full bg-glass-strong px-4 text-sm font-semibold text-foreground transition-colors hover:bg-glass-inset"
        >
          Retry
        </Link>
      ) : null}
    </GlassPanel>
  );
}
