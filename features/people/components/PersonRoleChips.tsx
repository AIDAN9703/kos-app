import { Children } from "react";
import { Badge } from "@/shared/components/ui/badge";
import { cn } from "@/shared/lib/utils/general-utils";
import { PERSON_ROLE_LABELS, type PersonRole } from "../domain/people";

/**
 * Each role has its own color so a list of people reads at a glance
 * (PORTALS 9: Super admin gold, Admin indigo, Operations blue, Finance lime,
 * Marketing fuchsia, Broker violet, Owner pink, Captain cyan, Crew emerald,
 * Guest sky, Deactivated red). Plain text chips, no icons.
 */
const ROLE_COLORS: Record<PersonRole, string> = {
  superadmin: "bg-primary/15 text-primary-strong ring-primary/30",
  admin: "bg-indigo-400/15 text-indigo-300 ring-indigo-400/30",
  ops: "bg-blue-400/15 text-blue-300 ring-blue-400/30",
  finance: "bg-lime-400/15 text-lime-300 ring-lime-400/30",
  marketing: "bg-fuchsia-400/15 text-fuchsia-300 ring-fuchsia-400/30",
  broker: "bg-violet-400/15 text-violet-300 ring-violet-400/30",
  owner: "bg-pink-400/15 text-pink-300 ring-pink-400/30",
  captain: "bg-cyan-400/15 text-cyan-300 ring-cyan-400/30",
  crew: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/30",
  guest: "bg-sky-400/15 text-sky-300 ring-sky-400/30",
};

const CHIP =
  "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset";

/**
 * One role's chip, in its color: a list of people's, "Broker" beside an
 * assignee's name, and a workspace member's level badge (Settings >
 * Workspace members' rows, Access levels and level cards, the person page's
 * Access row), so a level reads the same color everywhere.
 */
export function PersonRoleChip({ role, className }: { role: PersonRole; className?: string }) {
  return <span className={cn(CHIP, ROLE_COLORS[role], className)}>{PERSON_ROLE_LABELS[role]}</span>;
}

/**
 * A person's roles as chips, with Deactivated (a red Badge) first when it
 * applies. `hide` leaves out a role every row already has (the Owners pill's
 * "Owner").
 */
export function PersonRoleChips({
  roles,
  deactivated = false,
  hide,
  children,
}: {
  roles: readonly PersonRole[];
  deactivated?: boolean;
  hide?: PersonRole | null;
  /** Neutral facts after the roles, each a Badge: "No login", "Kept by KOS". */
  children?: React.ReactNode;
}) {
  const shown = hide ? roles.filter((role) => role !== hide) : roles;
  const chips = [
    deactivated ? (
      <Badge key="deactivated" tone="destructive">
        Deactivated
      </Badge>
    ) : null,
    ...shown.map((role) => <PersonRoleChip key={role} role={role} />),
    ...Children.toArray(children),
  ].filter(Boolean);
  if (chips.length === 0) return null;
  return <span className="inline-flex flex-wrap items-center gap-1">{chips}</span>;
}
