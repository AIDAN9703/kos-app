import { signInState, type LoginMarks } from "@/features/users/sign-in-state";
import {
  ASSIGNABLE_ROLE_LABELS,
  rolesForTeamAccess,
  TEAM_ACCESS,
  teamAccessOf,
  type TeamAccess,
} from "@/features/users/user-roles.constants";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { holdsAdminPortal, PORTAL_ROLES, rolesCan, type Role } from "@/shared/lib/auth/permissions";
import {
  ADMIN_MESSAGES_ACCESS,
  ADMIN_SETTINGS_TABS,
  adminNavFor,
  mayAny,
  settingsTabsFor,
  type MayDo,
} from "@/shared/lib/constants/navigation-data";

/**
 * Settings > Team (PORTALS 3.5): KOS's own staff, every login whose roles
 * open the admin portal, each at one access level (TEAM_ACCESS). Not the
 * owner portal's Team (an owner's own people), which shares nothing with
 * this. Pure: the Team page, its sheets and the team doors (user.data.ts)
 * read their rules here.
 */

/** Where a team login stands: signed in, still to sign in, or switched off. */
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

/** "a", "a and b", "a, b and c". */
function listed(words: readonly string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/**
 * What a role opens, from the access lists the top bar, the command bar
 * (its pages: the pills, then Messages, then the Assistant) and the
 * settings rail use, each in its own order. team.test.ts checks the pages
 * against the command bar's own list (adminCommandPagesFor).
 */
function opensFor(may: MayDo): { pages: string[]; sections: string[] } {
  const pages = [
    ...adminNavFor(may).map((p) => p.label),
    ...(mayAny(may, ADMIN_MESSAGES_ACCESS) ? ["Messages"] : []),
    ...(mayAny(may, ADMIN_PAGE_ACCESS.assistant) ? ["Assistant"] : []),
  ];
  return { pages, sections: settingsTabsFor(may).map((s) => s.label) };
}

/** The pages and settings sections a level opens (teamAccessOpens says them in words). */
export function teamAccessPages(access: TeamAccess): { pages: string[]; sections: string[] } {
  const roles = rolesForTeamAccess(access);
  return opensFor((request) => rolesCan(roles, request));
}

/**
 * The one line under a level's card: "Opens Dashboard, Trips, … and
 * Messages. In Settings: Business rules, Team, … and Automations.", "Opens
 * Settings: Campaigns, Mailing list and Blog." for a level with no other
 * page, "Opens every page." for one with every page and every section.
 * Worked out from the permission tables, so it is always true.
 */
export function teamAccessOpens(access: TeamAccess): string {
  const { pages, sections } = teamAccessPages(access);
  const every = opensFor(() => true);
  if (pages.length === every.pages.length && sections.length === ADMIN_SETTINGS_TABS.length) {
    return "Opens every page.";
  }
  if (pages.length === 0) {
    return sections.length > 0 ? `Opens Settings: ${listed(sections)}.` : "Opens no page.";
  }
  const settings = sections.length > 0 ? ` In Settings: ${listed(sections)}.` : "";
  return `Opens ${listed(pages)}.${settings}`;
}

/** Most access first: Super admin, Admin, Operations, Finance, Marketing. */
const LEVEL_ORDER = new Map<TeamAccess, number>(TEAM_ACCESS.map((access, i) => [access, i]));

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
  alreadyOnTeam: "They're already on the team.",
  broker:
    "They're a broker. A login is on the team or a broker, not both: turn Broker off on their Directory page first.",
  deactivated: "That account is deactivated. Reactivate it on their Directory page first.",
  notOnTeam: "They're not on the team.",
  teamBroker:
    "They're on the KOS team. A login is on the team or a broker, not both: take them off the team in Settings > Team first.",
  ownSuperAdmin: "You can't remove your own super admin access.",
  withdraw:
    "This invite can't be withdrawn: they have more than a team login (another role, a guest record or some history). Pick No admin access instead.",
} as const;

/**
 * Why an existing login can't be given a team level, or null when it can:
 * it's on the team already, it's a broker (a login is the team's or a
 * broker's, not both), or it's deactivated.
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

/**
 * The person page's Access row, for a login on the team: "Operations, KOS
 * team", "Admin and Broker, KOS team" for an older login that is both.
 * Null for a login that isn't on the team.
 */
export function teamAccessWords(roles: readonly Role[]): string | null {
  const access = teamAccessOf(roles);
  if (!access) return null;
  const label = ASSIGNABLE_ROLE_LABELS[access].label;
  return `${roles.includes("broker") ? `${label} and Broker` : label}, KOS team`;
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
