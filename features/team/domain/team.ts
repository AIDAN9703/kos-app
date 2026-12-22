import { signInState, type LoginMarks } from "@/features/users/sign-in-state";
import { TEAM_ACCESS, type TeamAccess } from "@/features/users/user-roles.constants";
import { holdsAdminPortal, PORTAL_ROLES, type Role } from "@/shared/lib/auth/permissions";

/**
 * Settings > Workspace members (PORTALS 3.5): KOS's own staff, every login
 * whose roles open the admin portal, each at one access level
 * (TEAM_ACCESS). Not the owner portal's Team (an owner's own people), which
 * shares nothing with this. Pure: the Workspace members page, its sheets
 * and the team doors (user.data.ts) read their rules here. The code calls
 * it the team (features/team, team:manage); the screens say workspace
 * members. What each level can and can't do is access-levels.ts.
 */

/** Where a workspace member's login stands: signed in, still to sign in, or switched off. */
export type TeamStatus = "active" | "invited" | "deactivated";

export const TEAM_STATUS_LABELS: Record<TeamStatus, string> = {
  active: "Active",
  invited: "Invited",
  deactivated: "Deactivated",
};

/**
 * Deactivated (a Better Auth ban) first; else Invited while the login has
 * never signed in (signInState, the one rule the password emails use);
 * else Active.
 */
export function teamStatus(login: LoginMarks & { deactivated: boolean }): TeamStatus {
  if (login.deactivated) return "deactivated";
  return signInState(login) === "never" ? "invited" : "active";
}

/** Most access first: Super admin, Admin, Operations, Finance, Marketing. */
const LEVEL_ORDER = new Map<TeamAccess, number>(TEAM_ACCESS.map((access, i) => [access, i]));

/**
 * The level cards' order on Invite member and Add to workspace (and Manage,
 * before No admin access): the order people are most often given them,
 * Super admin last. The read-only Access levels panel and the list keep
 * TEAM_ACCESS's order, most access first; on the cards, the one that gives
 * everything is kept away from the first pick, since neither sheet asks
 * again before giving a level.
 */
export const LEVEL_CARD_ORDER: readonly TeamAccess[] = [
  "admin",
  "ops",
  "finance",
  "marketing",
  "superadmin",
];

/**
 * The list's order: Active and Invited, then Deactivated; within each by
 * level (Super admin first), then by name.
 */
export function sortTeam<T extends { status: TeamStatus; access: TeamAccess; name: string }>(
  members: readonly T[]
): T[] {
  const gone = (m: T) => (m.status === "deactivated" ? 1 : 0);
  return [...members].sort(
    (a, b) =>
      gone(a) - gone(b) ||
      (LEVEL_ORDER.get(a.access) ?? 0) - (LEVEL_ORDER.get(b.access) ?? 0) ||
      a.name.localeCompare(b.name, "en", { sensitivity: "base" })
  );
}

/** What the team doors say when they refuse (user.data.ts), and the sheets show. */
export const TEAM_REFUSALS = {
  alreadyOnTeam: "They're already a workspace member.",
  broker:
    "They're a broker. A login is a workspace member or a broker, not both: turn Broker off on their Directory page first.",
  deactivated: "That account is deactivated. Reactivate it on their Directory page first.",
  notOnTeam: "They're not a workspace member.",
  teamBroker:
    "They're a workspace member. A login is a workspace member or a broker, not both: take their access away in Settings > Workspace members first.",
  ownSuperAdmin: "You can't remove your own super admin access.",
  withdraw:
    "This invite can't be withdrawn: their login has more than workspace access (another role, a guest record or some history). Pick No admin access instead.",
} as const;

/**
 * Why an existing login can't be given a team level, or null when it can:
 * it's a workspace member already, it's a broker (a login is a workspace
 * member or a broker, not both), or it's deactivated.
 */
export function teamGrantRefusal(login: {
  roles: readonly Role[];
  deactivated: boolean;
}): string | null {
  if (holdsAdminPortal(login.roles)) return TEAM_REFUSALS.alreadyOnTeam;
  if (login.roles.includes("broker")) return TEAM_REFUSALS.broker;
  if (login.deactivated) return TEAM_REFUSALS.deactivated;
  return null;
}

/** On the team, and holding nothing but its level (no captain, crew or broker). */
function onlyTheLevel(roles: readonly Role[]): boolean {
  return (
    holdsAdminPortal(roles) &&
    roles.every((role) => role === "customer" || (TEAM_ACCESS as readonly Role[]).includes(role))
  );
}

/**
 * An invite may be withdrawn (its login deleted) only while the login is
 * nothing but the invite: on the team, never signed in and not deactivated,
 * no other role (captain, crew, broker), no guest record, not on an owner's
 * team and no history. Never your own. Anything else keeps its login: take
 * the team level away instead (No admin access).
 */
export function mayWithdrawInvite(login: {
  roles: readonly Role[];
  status: TeamStatus;
  hasGuestRecord: boolean;
  onOwnerTeam: boolean;
  /** Nothing in the records points at the login (loginHasNoRecords). */
  noRecords: boolean;
  isSelf: boolean;
}): boolean {
  return (
    login.status === "invited" &&
    !login.isSelf &&
    onlyTheLevel(login.roles) &&
    !login.hasGuestRecord &&
    !login.onOwnerTeam &&
    login.noRecords
  );
}

/**
 * The part of mayWithdrawInvite read off the login itself: its level and
 * nothing else, never signed in, not deactivated, no guest record. Withdraw
 * checks it again under the delete's lock (deleteLogin's `bareInviteOnly`),
 * so a sign-in or a new role in the moment between the page's check and the
 * delete keeps the login.
 */
export function isBareInvite(
  login: LoginMarks & { roles: readonly Role[]; deactivated: boolean; hasGuestRecord: boolean }
): boolean {
  return onlyTheLevel(login.roles) && teamStatus(login) === "invited" && !login.hasGuestRecord;
}

/** One logged role change (user.roles_changed): its roles before and after, who and when. */
export interface TeamRoleChange {
  userId: string;
  at: Date;
  /** Who made it, by name; null when it wasn't a person, or their login is gone. */
  by: string | null;
  /** The event's before and after: `{ roles: [...] }`. */
  before: unknown;
  after: unknown;
}

const rolesIn = (value: unknown): string[] => {
  const roles = (value as { roles?: unknown } | null)?.roles;
  return Array.isArray(roles) ? roles.filter((r): r is string => typeof r === "string") : [];
};

const opensAdmin = (roles: readonly string[]) =>
  roles.some((role) => (PORTAL_ROLES as readonly string[]).includes(role));

/**
 * When each login last joined the team, and who put them on it: the latest
 * role change that took them from no admin access to some. That, not when
 * the login was made, is when they were invited or added (a guest given
 * access joined long after their login). Logins with no such change (older
 * than the log) aren't in the map.
 */
export function joinedTeam(
  changes: readonly TeamRoleChange[]
): Map<string, { at: Date; by: string | null }> {
  const out = new Map<string, { at: Date; by: string | null }>();
  for (const change of changes) {
    if (opensAdmin(rolesIn(change.before)) || !opensAdmin(rolesIn(change.after))) continue;
    const seen = out.get(change.userId);
    if (!seen || change.at > seen.at) out.set(change.userId, { at: change.at, by: change.by });
  }
  return out;
}
