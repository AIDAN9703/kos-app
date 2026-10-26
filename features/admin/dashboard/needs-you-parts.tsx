import { NEEDS_YOU_KIND_LABELS } from "@/features/reports/domain/needs-you";
import type { NeedsYouGroup, NeedsYouKind } from "@/features/reports/today.types";
import { adminInitials } from "@/shared/lib/utils/people-display";
import { cn } from "@/shared/lib/utils/general-utils";

/** How a Needs you row reads, wherever it's listed (Today, the bell). */

/** Each kind has its own color: Guest sky, Owner pink, Crew cyan, Money emerald, System violet. */
const KIND_COLORS: Record<NeedsYouKind, string> = {
  guest: "bg-sky-400/15 text-sky-300 ring-sky-400/30",
  owner: "bg-pink-400/15 text-pink-300 ring-pink-400/30",
  crew: "bg-cyan-400/15 text-cyan-300 ring-cyan-400/30",
  money: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/30",
  system: "bg-violet-400/15 text-violet-300 ring-violet-400/30",
};

export function KindChip({ kind, className }: { kind: NeedsYouKind; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 min-w-[72px] shrink-0 items-center justify-center rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset",
        KIND_COLORS[kind],
        className
      )}
    >
      {NEEDS_YOU_KIND_LABELS[kind]}
    </span>
  );
}

/** The Assigned person's initials. */
export function AssigneeAvatar({ name }: { name: string }) {
  return (
    <span
      role="img"
      aria-label={`Assigned to ${name}`}
      title={name}
      className="inline-grid size-7 shrink-0 place-items-center rounded-full bg-glass-strong text-[11px] font-bold text-foreground ring-1 ring-inset ring-glass-border"
    >
      {adminInitials(name) || "?"}
    </span>
  );
}

/** Now glows red, Today is amber, This week is quiet. */
export function GroupDot({ group }: { group: NeedsYouGroup }) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-2 shrink-0 rounded-full",
        group === "now" && "bg-destructive shadow-[0_0_10px_var(--destructive)]",
        group === "today" && "bg-warning",
        group === "week" && "bg-muted-foreground/50"
      )}
    />
  );
}
