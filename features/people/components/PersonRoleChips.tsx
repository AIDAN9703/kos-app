import { Children } from "react";
import { cn } from "@/shared/lib/utils/general-utils";
import { PERSON_ROLE_LABELS, type PersonRole } from "../domain/people";

/**
 * Each role has its own color so a list of people reads at a glance
 * (PORTALS 9: Super admin gold, Admin indigo, Broker violet, Owner pink,
 * Captain cyan, Crew emerald, Guest sky, Deactivated red). Plain text chips,
 * no icons.
 */
const ROLE_COLORS: Record<PersonRole, string> = {
  superadmin: "bg-primary/15 text-primary-strong ring-primary/30",
  admin: "bg-indigo-400/15 text-indigo-300 ring-indigo-400/30",
  broker: "bg-violet-400/15 text-violet-300 ring-violet-400/30",
  owner: "bg-pink-400/15 text-pink-300 ring-pink-400/30",
  captain: "bg-cyan-400/15 text-cyan-300 ring-cyan-400/30",
  crew: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/30",
  guest: "bg-sky-400/15 text-sky-300 ring-sky-400/30",
};

const CHIP =
  "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset";

/** One role's chip, in its color: a list of people's, or "Broker" beside an assignee's name. */
export function PersonRoleChip({ role, className }: { role: PersonRole; className?: string }) {
  return <span className={cn(CHIP, ROLE_COLORS[role], className)}>{PERSON_ROLE_LABELS[role]}</span>;
}

/** A neutral fact beside the roles: "No login", "Kept by KOS". */
export function PersonTag({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={cn(CHIP, "bg-glass-inset text-foreground/80 ring-glass-border", className)}>
      {children}
    </span>
  );
}

/**
 * A person's roles as chips, with Deactivated first when it applies. `hide`
 * leaves out a role every row already has (the Owners pill's "Owner").
 * `trailing` (the person page's access pencil) is glued to the last chip,
 * so on a phone it never wraps onto a line of its own.
 */
export function PersonRoleChips({
  roles,
  deactivated = false,
  hide,
  children,
  trailing,
  className,
}: {
  roles: readonly PersonRole[];
  deactivated?: boolean;
  hide?: PersonRole | null;
  /** Neutral tags after the roles. */
  children?: React.ReactNode;
  trailing?: React.ReactNode;
  className?: string;
}) {
  const shown = hide ? roles.filter((role) => role !== hide) : roles;
  const chips = [
    deactivated ? (
      <span
        key="deactivated"
        className={cn(CHIP, "bg-destructive/15 text-destructive ring-destructive/30")}
      >
        Deactivated
      </span>
    ) : null,
    ...shown.map((role) => <PersonRoleChip key={role} role={role} />),
    ...Children.toArray(children),
  ].filter(Boolean);
  if (chips.length === 0 && !trailing) return null;
  const last = trailing ? chips.pop() : null;
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1", className)}>
      {chips}
      {trailing ? (
        <span className="inline-flex items-center gap-1">
          {last}
          {trailing}
        </span>
      ) : null}
    </span>
  );
}
