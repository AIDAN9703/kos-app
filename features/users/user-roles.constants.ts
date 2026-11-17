import type { Role } from "@/shared/lib/auth/permissions";

/** Roles a super admin assigns on the people pages (shared with the browser). */
export const ASSIGNABLE_ROLES = ["admin", "superadmin", "broker"] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

/** Add person > Staff's roles: a broker is added as a Broker, with their rate. */
export const STAFF_ROLES = ["admin", "superadmin"] as const satisfies readonly AssignableRole[];

export const ASSIGNABLE_ROLE_LABELS: Record<
  AssignableRole,
  { label: string; description: string }
> = {
  admin: {
    label: "Admin",
    description:
      "Runs bookings, leads, owners and boats. Can't change roles, broker rates, refunds, payouts or settings.",
  },
  superadmin: {
    label: "Super admin",
    description: "Everything, including roles, broker rates, refunds, owner payouts and settings.",
  },
  broker: {
    label: "Broker",
    description:
      "Quotes for their own clients: adds a client, prices from the rate card, sends the quote, sees whether they paid and their own commission.",
  },
};

/**
 * A staff or broker login: one holding an assignable role. Only a super
 * admin changes it (team:manage), so an admin can't take one over.
 */
export function isTeamLogin(roles: readonly Role[]): boolean {
  return roles.some((role) => (ASSIGNABLE_ROLES as readonly Role[]).includes(role));
}

/**
 * The picked roles with one switched on or off. A super admin is always an
 * admin too: Super admin brings Admin with it, and Admin takes it away. An
 * admin is never a broker (admins don't earn commission): ticking one
 * unticks the other.
 */
export function toggleAssignableRole(
  picked: readonly AssignableRole[],
  role: AssignableRole
): AssignableRole[] {
  if (picked.includes(role)) {
    return picked.filter((r) => r !== role && !(role === "admin" && r === "superadmin"));
  }
  const kept: AssignableRole[] =
    role === "broker"
      ? picked.filter((r) => r !== "admin" && r !== "superadmin")
      : picked.filter((r) => r !== "broker");
  return role === "superadmin" && !kept.includes("admin")
    ? [...kept, "admin", role]
    : [...kept, role];
}
