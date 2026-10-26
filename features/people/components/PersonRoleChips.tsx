import { cn } from "@/shared/lib/utils/general-utils";
import { PERSON_ROLE_LABELS, type PersonRole } from "../domain/people";

/**
 * Each role has its own color so a list of people reads at a glance
 * (PORTALS 9: Staff gold, Broker violet, Owner pink, Captain cyan, Crew
 * emerald, Guest sky, Deactivated red). Plain text chips, no icons.
 */
const ROLE_COLORS: Record<PersonRole, string> = {
  staff: "bg-primary/15 text-primary-strong ring-primary/30",
  broker: "bg-violet-400/15 text-violet-300 ring-violet-400/30",
  owner: "bg-pink-400/15 text-pink-300 ring-pink-400/30",
  captain: "bg-cyan-400/15 text-cyan-300 ring-cyan-400/30",
  crew: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/30",
  guest: "bg-sky-400/15 text-sky-300 ring-sky-400/30",
};

const CHIP = "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset";

/** A neutral fact beside the roles: "No login", "Kept by KOS". */
export function PersonTag({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn(CHIP, "bg-glass-inset text-foreground/80 ring-glass-border", className)}>{children}</span>;
}

/** A person's roles as chips, with Deactivated first when it applies. */
export function PersonRoleChips({
  roles,
  deactivated = false,
  children,
  className,
}: {
  roles: readonly PersonRole[];
  deactivated?: boolean;
  /** Neutral tags after the roles. */
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1", className)}>
      {deactivated ? (
        <span className={cn(CHIP, "bg-destructive/15 text-destructive ring-destructive/30")}>Deactivated</span>
      ) : null}
      {roles.map((role) => (
        <span key={role} className={cn(CHIP, ROLE_COLORS[role])}>
          {PERSON_ROLE_LABELS[role]}
        </span>
      ))}
      {children}
    </span>
  );
}
