import type { PermissionRequest, Role } from "@/shared/lib/auth/permissions";

/** Roles a super admin assigns on the people pages (shared with the browser). */
export const ASSIGNABLE_ROLES = [
  "admin",
  "superadmin",
  "ops",
  "finance",
  "marketing",
  "broker",
] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

/**
 * The department roles (staff roles spec): Operations, Finance, Marketing.
 * Each stands alone on a login: never two of them, never with Admin, Super
 * admin or Broker (user.validation, toggleAssignableRole).
 */
export const DEPARTMENT_ROLES = [
  "ops",
  "finance",
  "marketing",
] as const satisfies readonly AssignableRole[];
export type DepartmentRole = (typeof DEPARTMENT_ROLES)[number];

/** Add person > Staff's roles: a broker is added as a Broker, with their rate. */
export const STAFF_ROLES = [
  "admin",
  "superadmin",
  ...DEPARTMENT_ROLES,
] as const satisfies readonly AssignableRole[];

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
  ops: {
    label: "Operations",
    description:
      "Runs trips and leads at rate-card prices, and adds guests, captains and crew. Sees what guests pay, never what KOS keeps, owner pay or payouts.",
  },
  finance: {
    label: "Finance",
    description:
      "Sees all the money, every Money tab and the accountant's CSV, and records Zelle, cash and check payments. Changes nothing else.",
  },
  marketing: {
    label: "Marketing",
    description: "Campaigns and the blog, and nothing else.",
  },
  broker: {
    label: "Broker",
    description:
      "Quotes for their own clients: adds a client, prices from the rate card, sends the quote, sees whether they paid and their own commission.",
  },
};

const isDepartment = (role: string): role is DepartmentRole =>
  (DEPARTMENT_ROLES as readonly string[]).includes(role);

/** "Operations", "Finance" or "Marketing" for a login holding one of them, else null. */
export function departmentLabel(roles: readonly Role[]): string | null {
  const held = roles.find(isDepartment);
  return held ? ASSIGNABLE_ROLE_LABELS[held].label : null;
}

/**
 * A staff or broker login: one holding an assignable role (the department
 * roles too). Only a super admin changes it (team:manage), so an admin can't
 * take one over.
 */
export function isTeamLogin(roles: readonly Role[]): boolean {
  return roles.some((role) => (ASSIGNABLE_ROLES as readonly Role[]).includes(role));
}

/**
 * The picked roles with one switched on or off. A super admin is always an
 * admin too: Super admin brings Admin with it, and Admin takes it away. An
 * admin is never a broker (admins don't earn commission): ticking one
 * unticks the other. A department role stands alone: ticking one unticks
 * every other role, and ticking any other role unticks it.
 */
export function toggleAssignableRole(
  picked: readonly AssignableRole[],
  role: AssignableRole
): AssignableRole[] {
  if (picked.includes(role)) {
    return picked.filter((r) => r !== role && !(role === "admin" && r === "superadmin"));
  }
  if (isDepartment(role)) return [role];
  const others = picked.filter((r) => !isDepartment(r));
  const kept: AssignableRole[] =
    role === "broker"
      ? others.filter((r) => r !== "admin" && r !== "superadmin")
      : others.filter((r) => r !== "broker");
  return role === "superadmin" && !kept.includes("admin")
    ? [...kept, "admin", role]
    : [...kept, role];
}

/** Said when a department role is picked with another role. */
export const DEPARTMENT_STANDS_ALONE =
  "Operations, Finance and Marketing each stand alone: pick one, without Admin, Super admin or Broker.";

/**
 * Whether these assignable roles break the department rule: a department
 * role stands alone (one per login, never with Admin, Super admin or
 * Broker). The Access row's and Add person's check (user.validation).
 */
export function departmentClash(roles: readonly AssignableRole[]): boolean {
  const departments = roles.filter(isDepartment).length;
  return departments > 1 || (departments === 1 && roles.length > 1);
}

/** The jobs a login is given and taken away on the person page (the ⋯ menu), not in Access. */
export const CREW_JOBS_ROLES = ["captain", "crew"] as const satisfies readonly Role[];
export type CrewJobRole = (typeof CREW_JOBS_ROLES)[number];

/**
 * Making someone a captain or crew, and stopping it (promoteToCaptain,
 * promoteToCrew, endJob): the team who add people and change their details
 * (user:create and user:update) and put captains and crew on trips
 * (trip:confirm). Admins, super admins and Operations. Not user:set-role:
 * the role written is always captain or crew, fixed by the server, so it
 * isn't Access (which stays a super admin's, team:manage).
 */
export const CREW_JOBS: PermissionRequest = {
  user: ["create", "update"],
  trip: ["confirm"],
};

/**
 * What saving this role change needs (recordRoleChange): captain or crew
 * given or taken away, and nothing else, is CREW_JOBS; any other role is
 * user:set-role (the Access row's doors check team:manage as well). A save
 * that changed nothing (Make a captain on someone who already is one, Stop
 * on someone who no longer is, Access saved again) writes no role and logs
 * nothing, so it needs only CREW_JOBS, the lesser of the two; but for a
 * broker it makes their broker record again (recordRoleChange), which is
 * Access's, so then it's user:set-role.
 */
export function roleChangeNeeds(
  before: readonly Role[],
  after: readonly Role[]
): PermissionRequest {
  const changed = [
    ...after.filter((r) => !before.includes(r)),
    ...before.filter((r) => !after.includes(r)),
  ].filter((r) => r !== "customer");
  if (changed.length === 0) return after.includes("broker") ? { user: ["set-role"] } : CREW_JOBS;
  const jobsOnly = changed.every((r) => (CREW_JOBS_ROLES as readonly Role[]).includes(r));
  return jobsOnly ? CREW_JOBS : { user: ["set-role"] };
}
