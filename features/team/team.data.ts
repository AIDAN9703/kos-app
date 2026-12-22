import "server-only";

import { db } from "@/database/client";
import { loginHasNoRecords } from "@/features/users/queries/login-history.reads";
import { signInState } from "@/features/users/sign-in-state";
import { teamAccessOf } from "@/features/users/user-roles.constants";
import { claimsTrips } from "@/shared/lib/auth/permissions";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";
import {
  joinedTeam,
  mayWithdrawInvite,
  sortTeam,
  teamGrantRefusal,
  teamStatus,
} from "./domain/team";
import {
  findTeamLogin,
  listStaffLogins,
  staffNumbers,
  teamRoleChanges,
} from "./queries/team.reads";
import type { TeamGrant, TeamMember, TeamPageVM } from "./team.types";

/**
 * Settings > Workspace members (PORTALS 3.5): KOS's own staff. Reading the
 * list is user:list (admins, super admins, Operations and Finance);
 * changing anything is team:manage (super admins), whose doors are in
 * features/users/user.data.ts.
 */

/**
 * The Workspace members page: every staff login with its level and status, deactivated
 * ones too, in sortTeam's order. `canManage` turns on Invite, Manage,
 * Resend and Withdraw. `grant`: a login a super admin is giving a level
 * from its person page (?grant=<userId>), with why it can't be, if so.
 */
export async function getTeamPage(opts: { grant?: string | null } = {}): Promise<TeamPageVM> {
  const me = await assertCan({ user: ["list"] });
  const canManage = can(me, { team: ["manage"] });
  const logins = await listStaffLogins(db);
  const ids = logins.map((l) => l.id);
  const numbers = await staffNumbers(db, ids);
  const joined = joinedTeam(await teamRoleChanges(db, ids));

  const members: TeamMember[] = [];
  for (const login of logins) {
    const access = teamAccessOf(login.roles);
    // Every login listed opens the admin portal, so it holds a level.
    if (!access) continue;
    const status = teamStatus(login);
    const isSelf = login.id === me.id;
    const n = numbers.get(login.id) ?? { openTrips: 0, openLeads: 0 };
    const join = joined.get(login.id);
    const facts = {
      roles: login.roles,
      status,
      hasGuestRecord: login.hasGuestRecord,
      onOwnerTeam: login.onOwnerTeam,
      isSelf,
    };
    // The history check only where the rest already allows it.
    const canWithdraw =
      canManage &&
      mayWithdrawInvite({ ...facts, noRecords: true }) &&
      (await loginHasNoRecords(db, login.id));
    members.push({
      userId: login.id,
      name: login.name,
      firstName: login.firstName?.trim() || login.name.split(/\s+/)[0],
      email: login.email,
      phone: login.phone,
      access,
      alsoBroker: login.roles.includes("broker"),
      status,
      addedAt: join?.at ?? login.createdAt,
      addedBy: join?.by ?? null,
      openTrips: n.openTrips,
      openLeads: n.openLeads,
      takesTrips: claimsTrips(login.roles),
      canWithdraw,
      isSelf,
    });
  }

  return {
    members: sortTeam(members),
    canManage,
    meId: me.id,
    grant: canManage && opts.grant ? await grantFor(opts.grant) : null,
  };
}

/** A login to give a level from its person page, or null when the id is nobody. */
async function grantFor(userId: string): Promise<TeamGrant | null> {
  if (!isUuid(userId)) return null;
  const login = await findTeamLogin(db, { id: userId });
  if (!login) return null;
  return {
    userId: login.id,
    name: login.name,
    email: login.email,
    signedIn: signInState(login) !== "never",
    refusal: teamGrantRefusal(login),
  };
}
