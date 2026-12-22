import "server-only";

import { db } from "@/database/client";
import { findLoginByEmail } from "@/features/commissions/queries/brokers.reads";
import { findCustomerByUser } from "@/features/customers/queries/customers.reads";
import { deleteGuest, linkCustomerToUser } from "@/features/customers/use-cases";
import { alertAccessChange, type AccessChange } from "@/features/messaging/access-alerts";
import { OWNER_MEMBERS } from "@/features/owner-accounts/domain/staff-access";
import {
  mayWithdrawInvite,
  TEAM_REFUSALS,
  teamGrantRefusal,
  teamStatus,
} from "@/features/team/domain/team";
import { findTeamLogin, type TeamLoginRow } from "@/features/team/queries/team.reads";
import type {
  InviteToTeamResult,
  SetTeamAccessResult,
  TeamEmail,
} from "@/features/team/team.types";
import { deleteLogin, recordRoleChange } from "@/features/users/use-cases";
import { recordDeactivation } from "@/features/users/use-cases/record-deactivation";
import { recordLoginDetailsChange } from "@/features/users/use-cases/record-login-details-change";
import { emailWouldChange, isOwnLogin, loginLockedFor } from "@/features/users/login-guard";
import { signInState, type PasswordEmail } from "@/features/users/sign-in-state";
import {
  ASSIGNABLE_ROLES,
  isTeamLogin,
  rolesForTeamAccess,
  type AssignableRole,
  type TeamAccess,
} from "@/features/users/user-roles.constants";
import { userService } from "@/features/users/user.service";
import {
  assignableRolesSchema,
  createUserSchema,
  inviteToTeamSchema,
  teamAccessSchema,
  updateUserDetailsSchema,
  type CreateUserInput,
  type InviteToTeamInput,
  type UpdateUserDetailsInput,
} from "@/features/users/user.validation";
import { staffActor } from "@/shared/lib/auth/actor";
import { holdsAdminPortal, type PermissionRequest, type Role } from "@/shared/lib/auth/permissions";
import { displayName, type SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, invalidFieldsFrom, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { isLoginId } from "@/shared/lib/utils/general-utils";

/**
 * Logins (admins): a person's account on their Directory page, and changes
 * to it. Each function checks Better Auth's user permissions (get, create,
 * update, set-email, set-role, ban, delete). The team's logins are a super
 * admin's (team:manage): Settings > Workspace members' doors (inviteToTeam,
 * setTeamAccess, withdrawTeamInvite), the Access row's Broker
 * (setBrokerAccess), and changing a staff or broker login. The login of
 * someone on an owner's team needs owner:members (admins hold it)
 * (assertMayChangeLogin, loginLockedFor). Changing the email a login signs
 * in with needs set-email as well as update. People manage their own
 * accounts through profile.data.ts instead. The Directory list and the
 * person page read through features/people/people.data.ts.
 *
 * Every role change is logged, and granting the broker role gives them a
 * broker row (recordRoleChange); so is every deactivation and reactivation
 * (recordDeactivation), and every change staff make to a login's email,
 * phone or name (recordLoginDetailsChange). A new account is linked to its customer
 * (linkCustomerToUser), which happens only once the email is verified.
 *
 * Every change to a staff or broker login's access also emails every super
 * admin, once it's saved (tellSuperAdmins): an invite, a level or Broker
 * given, changed or taken away, an invite withdrawn, its sign-in email
 * changed, deactivating, reactivating and deleting it. Your own sign-in
 * email isn't changed here: Account settings changes it, with a code.
 */

/**
 * After their roles were saved: the change in the log, and their broker row
 * when they hold the broker role (made once, and active again).
 */
async function recordRoles(
  me: SessionUser,
  userId: string,
  before: Role[],
  after: Role[]
): Promise<void> {
  await runUseCase(recordRoleChange, { userId, before, after }, staffActor(me));
}

function requireUserId(id: string): void {
  if (!isLoginId(id)) throw new UserFacingError("User not found", 404);
}

/**
 * After a change to someone's login was saved: every super admin is emailed
 * who did what to whom, and when, if it was a staff or broker login's
 * access (alertAccessChange decides, and never throws, so a failed alert
 * never fails the change).
 */
async function tellSuperAdmins(
  me: SessionUser,
  change: Omit<AccessChange, "by" | "at">
): Promise<void> {
  await alertAccessChange({ ...change, by: { name: me.name, email: me.email }, at: new Date() });
}

/** Said when someone changes their own sign-in email on their Directory page. */
export const OWN_EMAIL_REFUSAL =
  "Change your own email in Account settings, where it's confirmed with a code.";

/** Said to staff without user:delete (Operations, Finance, Marketing): admins hold it. */
const DELETE_LOGIN_REFUSED = "Only an admin can delete a login.";

/**
 * A login, as it was before a change, for tellSuperAdmins. `emailVerified`:
 * its email was confirmed, so an email change may warn that address.
 */
type LoginFacts = {
  email: string;
  emailVerified: boolean;
  name: string;
  roles: Role[];
  deactivated: boolean;
};
/** Whether the login is deactivated now; null when that can't be read. */
async function stateNow(id: string): Promise<boolean | null> {
  try {
    return (await userService.loginGuardOf(id))?.deactivated ?? null;
  } catch {
    return null;
  }
}

const personOf = (id: string, login: Pick<LoginFacts, "email" | "name">) => ({
  id,
  name: login.name,
  email: login.email,
});

/**
 * `me` may change this login: their own, someone else's staff or broker one
 * only with team:manage, and one on an owner's team only with owner:members
 * (loginLockedFor), so an admin can't take over a founder's account, nor
 * staff without owner:members an owner's and its money in the portal (a new
 * email, then a password link to it). Returns the
 * login's email as stored, its name and its roles. `forDelete`: a delete leaves an owner's team to
 * the delete's own rule, which refuses every such login ("remove them there
 * first").
 */
async function assertMayChangeLogin(
  me: SessionUser,
  id: string,
  { forDelete = false }: { forDelete?: boolean } = {}
): Promise<LoginFacts> {
  requireUserId(id);
  const login = await userService.loginGuardOf(id);
  if (!login) throw new UserFacingError("User not found", 404);
  const locked = loginLockedFor({
    isSelf: isOwnLogin(id, me),
    mayManageTeam: can(me, { team: ["manage"] }),
    mayManageOwnerTeams: can(me, OWNER_MEMBERS),
    roles: login.roles,
    onOwnerTeam: login.onOwnerTeam && !forDelete,
  });
  if (locked) {
    throw new AccessDenied(
      login.onOwnerTeam && !isTeamLogin(login.roles)
        ? "Only an admin can change the login of someone on an owner's team."
        : "Only a super admin can change a staff or broker login."
    );
  }
  return {
    email: login.email,
    emailVerified: login.emailVerified,
    name: login.name,
    roles: login.roles,
    deactivated: login.deactivated,
  };
}

/**
 * `me` may delete this login (with a guest record of theirs, customers.data.ts
 * too): user:delete, someone else's staff or broker login only a super
 * admin's (assertMayChangeLogin), and never their own. Returns the login as
 * it is before the delete (its email, name and roles).
 */
export async function assertMayDeleteLogin(me: SessionUser, id: string): Promise<LoginFacts> {
  if (!can(me, { user: ["delete"] })) {
    throw new AccessDenied(me.isStaff ? DELETE_LOGIN_REFUSED : "Only the KOS team can do that.");
  }
  const login = await assertMayChangeLogin(me, id, { forDelete: true });
  if (isOwnLogin(id, me)) throw new UserFacingError("You can't delete your own account here.");
  return login;
}

// ============================================================================
// WRITES
// ============================================================================

/**
 * Add person > Captain or Crew (user:create): a login with no role, whose
 * profile their page opens next. Nothing is emailed here: saving the
 * profile sends the set-up email (promoteToCaptain, promoteToCrew), so it
 * says captain or crew. It never gives a role: staff are invited from
 * Settings > Workspace members (inviteToTeam) and brokers added through Add person >
 * Broker (addBroker). Returns its id. The customer link is retried by
 * itself when they verify.
 */
export async function createUser(input: CreateUserInput): Promise<{ id: string }> {
  const me = await assertCan({ user: ["create"] });
  const parsed = createUserSchema.safeParse(input);
  if (!parsed.success) throw invalidFieldsFrom(parsed.error);
  const { id } = await userService.createUser({
    firstName: parsed.data.firstName,
    lastName: parsed.data.lastName,
    email: parsed.data.email,
    phoneNumber: parsed.data.phoneNumber ?? null,
    roles: [],
  });
  try {
    // Links only a verified email; a new account's isn't yet, so this is
    // usually a no-op and the link happens when they verify (auth hooks).
    await runUseCase(linkCustomerToUser, { userId: id }, staffActor(me));
  } catch (error) {
    console.error("[createUser] customer link failed", error);
  }
  return { id };
}

/**
 * Change a person's name, email or phone (one row of their page). A new
 * email to sign in with needs user:set-email too: it's how a login is taken
 * over (a password link goes to it next). The same email in other capitals
 * isn't a change. Never your own email: Account settings changes it, with a
 * code from the inbox (OWN_EMAIL_REFUSAL), so a stolen session can't move
 * it here. A new email on a staff or broker login is emailed to every super
 * admin, and to its old address when that one was confirmed (tellSuperAdmins).
 */
export async function updateUserDetails(id: string, input: UpdateUserDetailsInput): Promise<void> {
  const me = await assertCan({ user: ["update"] });
  const login = await assertMayChangeLogin(me, id);
  const parsed = updateUserDetailsSchema.safeParse(input);
  if (!parsed.success) throw invalidFieldsFrom(parsed.error);
  const newEmail = emailWouldChange(login.email, parsed.data.email);
  if (newEmail && isOwnLogin(id, me)) throw new AccessDenied(OWN_EMAIL_REFUSAL);
  if (newEmail && !can(me, { user: ["set-email"] })) {
    throw new AccessDenied("Only an admin can change the email someone signs in with.");
  }
  const { changes } = await userService.updateDetails(id, parsed.data);
  const email = changes.find((c) => c.field === "email");
  try {
    await runUseCase(recordLoginDetailsChange, { userId: id, changes }, staffActor(me));
  } finally {
    if (email) {
      await tellSuperAdmins(me, {
        kind: "email",
        person: personOf(id, login),
        before: login.roles,
        after: login.roles,
        newEmail: email.now,
        oldEmailConfirmed: login.emailVerified,
      });
    }
  }
}

// ============================================================================
// THE TEAM (Settings > Workspace members) AND THE ACCESS ROW'S BROKER
// ============================================================================

/**
 * The set-up email, when the login hasn't signed in yet: after the login
 * and its role change are saved, so a failed send leaves the access given
 * and says so ("failed": Resend invite sends it again).
 */
async function setUpEmailFor(userId: string): Promise<TeamEmail> {
  try {
    return (await userService.sendSetUpEmail(userId)) ? "sent" : "none";
  } catch (error) {
    console.error("[team] set-up email failed", error);
    return "failed";
  }
}

/**
 * The team's doors are a super admin's (team:manage), said plainly to anyone
 * else on the team, before the Better Auth statements the door's own calls
 * need (`needs`: set-role, create or delete), so an admin or Operations hears
 * why and not a bare "not allowed".
 */
async function assertManagesTeam(needs: PermissionRequest): Promise<SessionUser> {
  const me = await assertCan({ portal: ["admin"] });
  if (!can(me, { team: ["manage"] })) {
    throw new AccessDenied("Only a super admin can change someone's access.");
  }
  if (!can(me, needs)) throw new AccessDenied();
  return me;
}

/** A login, read for a team door, or a 404. */
async function teamLoginOf(by: { id: string } | { email: string }): Promise<TeamLoginRow> {
  const login = await findTeamLogin(db, by);
  if (!login) throw new UserFacingError("User not found", 404);
  return login;
}

/**
 * Settings > Workspace members > Invite (team:manage, super admins; user create and
 * set-role, which Better Auth checks again on its own calls). One level
 * per login (TEAM_ACCESS).
 * - A new email: the login is made with the level's roles, the change is
 *   logged with who did it (recordRoleChange), then the set-up email goes
 *   (as Add person's did: it names the level). A send that fails leaves
 *   the invite standing (`email: "failed"`); a log line that fails is
 *   `accessIncomplete`. The guest record links when they verify.
 * - An email that already has a login: refused when it's on the team, a
 *   broker or deactivated (teamGrantRefusal). Otherwise nothing changes and
 *   the sheet asks first (`exists`); with `existing` it's given the level
 *   (captain and crew kept), logged, and emailed the set-up email only if
 *   it has never signed in (`granted`).
 */
export async function inviteToTeam(input: InviteToTeamInput): Promise<InviteToTeamResult> {
  const me = await assertManagesTeam({ user: ["create", "set-role"] });
  const parsed = inviteToTeamSchema.safeParse(input);
  if (!parsed.success) throw invalidFieldsFrom(parsed.error);
  const { access, existing, ...person } = parsed.data;
  const email = person.email.trim().toLowerCase();

  const found = await findLoginByEmail(db, email);
  if (found) {
    const login = await teamLoginOf({ id: found.id });
    const refusal = teamGrantRefusal(login);
    if (refusal) throw new UserFacingError(refusal, 409);
    await assertMayChangeLogin(me, login.id);
    const signedIn = signInState(login) !== "never";
    if (!existing) return { outcome: "exists", userId: login.id, name: login.name, signedIn };
    const { before, after } = await userService.setAssignableRoles(
      login.id,
      assignableRolesSchema.parse(rolesForTeamAccess(access))
    );
    try {
      await recordRoles(me, login.id, before, after);
    } finally {
      await tellSuperAdmins(me, {
        kind: "access",
        person: personOf(login.id, login),
        before,
        after,
      });
    }
    const sent = signedIn ? "none" : await setUpEmailFor(login.id);
    return { outcome: "granted", userId: login.id, name: login.name, email: sent };
  }

  const roles = rolesForTeamAccess(access);
  const { id } = await userService.createUser({
    firstName: person.firstName,
    lastName: person.lastName,
    email,
    phoneNumber: person.phoneNumber ?? null,
    roles,
  });
  let accessIncomplete = false;
  try {
    await recordRoles(me, id, [], roles);
  } catch (error) {
    console.error("[inviteToTeam] role change log failed", error);
    accessIncomplete = true;
  }
  await tellSuperAdmins(me, {
    kind: "invited",
    person: { id, name: displayName(person.firstName, person.lastName, email), email },
    before: [],
    after: roles,
  });
  const sent = await setUpEmailFor(id);
  try {
    // Links only a verified email; a new login's isn't yet, so this is usually a no-op and
    // the link happens when they verify (auth hooks).
    await runUseCase(linkCustomerToUser, { userId: id }, staffActor(me));
  } catch (error) {
    console.error("[inviteToTeam] customer link failed", error);
  }
  return { outcome: "invited", userId: id, email: sent, accessIncomplete };
}

/**
 * Settings > Workspace members' Manage sheet, and Add to workspace on a person page
 * (team:manage and user:set-role): give a login a level, change it, or
 * take it away (null: No admin access; they keep their account). The
 * level replaces every assignable role, so an older login that is staff and
 * a broker loses Broker too (its broker record is retired by
 * recordRoleChange); captain and crew are kept. Refused: a level for a
 * login that is only a broker or is deactivated (teamGrantRefusal), null
 * for one not on the team, and taking away your own super admin. A login
 * given its first level that has never signed in gets the set-up email.
 */
export async function setTeamAccess(
  id: string,
  rawAccess: TeamAccess | null
): Promise<SetTeamAccessResult> {
  const me = await assertManagesTeam({ user: ["set-role"] });
  requireUserId(id);
  const parsed = teamAccessSchema.nullable().safeParse(rawAccess);
  if (!parsed.success) throw new UserFacingError(parsed.error.issues[0].message);
  const access = parsed.data;
  // Only a super admin gets here, so their own login stays one: one is always left.
  if (isOwnLogin(id, me) && access !== "superadmin") {
    throw new UserFacingError(TEAM_REFUSALS.ownSuperAdmin);
  }
  await assertMayChangeLogin(me, id);
  const login = await teamLoginOf({ id });
  const onTeam = holdsAdminPortal(login.roles);
  if (!onTeam) {
    if (access === null) throw new UserFacingError(TEAM_REFUSALS.notOnTeam);
    const refusal = teamGrantRefusal(login);
    if (refusal) throw new UserFacingError(refusal);
  }
  // The one-department-role rule's home, checked again.
  const picked = assignableRolesSchema.parse(access ? rolesForTeamAccess(access) : []);
  const { before, after } = await userService.setAssignableRoles(id, picked);
  try {
    await recordRoles(me, id, before, after);
  } finally {
    await tellSuperAdmins(me, { kind: "access", person: personOf(id, login), before, after });
  }
  const email = !onTeam && signInState(login) === "never" ? await setUpEmailFor(id) : "none";
  return {
    name: login.name,
    joined: !onTeam,
    left: access === null,
    brokerOff: before.includes("broker") && !after.includes("broker"),
    email,
  };
}

const isAssignable = (role: Role): role is AssignableRole =>
  (ASSIGNABLE_ROLES as readonly Role[]).includes(role);

/**
 * The person page's Access row (team:manage and user:set-role): Broker on
 * or off. On gives them their broker record (made once, active again), off
 * retires it (recordRoleChange). Turning it on is refused for a login on the
 * team (a login is on the team or a broker, not both) and for a deactivated
 * one (an active broker record nobody can sign in to, in the broker lists);
 * turning it off is always allowed and keeps any team level.
 */
export async function setBrokerAccess(id: string, on: boolean): Promise<void> {
  const me = await assertManagesTeam({ user: ["set-role"] });
  requireUserId(id);
  const login = await assertMayChangeLogin(me, id);
  const { roles } = login;
  if (on && holdsAdminPortal(roles)) throw new UserFacingError(TEAM_REFUSALS.teamBroker);
  if (on && (await teamLoginOf({ id })).deactivated) {
    throw new UserFacingError(TEAM_REFUSALS.deactivated);
  }
  const kept = roles.filter(isAssignable).filter((role) => role !== "broker");
  const picked = assignableRolesSchema.parse(on ? ["broker"] : kept);
  const { before, after } = await userService.setAssignableRoles(id, picked);
  try {
    await recordRoles(me, id, before, after);
  } finally {
    await tellSuperAdmins(me, { kind: "access", person: personOf(id, login), before, after });
  }
}

/**
 * Settings > Workspace members' Withdraw (team:manage and user:delete): deletes an
 * invite's login, so the set-up link stops working. Only one that is
 * nothing but the invite (mayWithdrawInvite: never signed in, no other
 * role, guest record, owner team or history); any other is refused, and
 * the team level is taken away instead. The delete checks the login again
 * under its lock (`bareInviteOnly`), so a sign-in or a new role meanwhile
 * keeps it. The delete is logged on whoever withdrew it (deleteLogin).
 */
export async function withdrawTeamInvite(id: string): Promise<void> {
  const me = await assertManagesTeam({ user: ["delete"] });
  await assertMayDeleteLogin(me, id);
  const login = await teamLoginOf({ id });
  const withdrawable = mayWithdrawInvite({
    roles: login.roles,
    status: teamStatus(login),
    hasGuestRecord: login.hasGuestRecord,
    onOwnerTeam: login.onOwnerTeam,
    noRecords: await userService.hasNoRecords(id),
    isSelf: isOwnLogin(id, me),
  });
  if (!withdrawable) throw new UserFacingError(TEAM_REFUSALS.withdraw, 409);
  await runUseCase(deleteLogin, { userId: id, bareInviteOnly: true }, staffActor(me));
  await tellSuperAdmins(me, {
    kind: "invite_withdrawn",
    person: personOf(id, login),
    before: login.roles,
    after: [],
  });
}

/**
 * Email them the password email their login gets now: the set-up email if
 * they haven't signed in yet, else a link to choose a password, or to reset
 * theirs. Returns which. A deactivated login is sent none, so it's refused.
 */
export async function sendUserPasswordEmail(id: string): Promise<PasswordEmail> {
  const me = await assertCan({ user: ["update"] });
  await assertMayChangeLogin(me, id);
  const login = await userService.passwordEmailOf(id);
  if (!login) throw new UserFacingError("User not found", 404);
  if (!login.kind) {
    throw new UserFacingError(
      "They're deactivated, so they can't be sent one. Reactivate them first."
    );
  }
  await userService.sendPasswordEmail(login.email);
  return login.kind;
}

/**
 * Deactivate (signed out everywhere, can't sign in; history kept) or
 * reactivate. Logged on the person with who did it (recordDeactivation).
 * Never your own, so the last super admin stays.
 */
export async function setUserDeactivated(id: string, deactivated: boolean): Promise<void> {
  const me = await assertCan({ user: ["ban"] });
  const login = await assertMayChangeLogin(me, id);
  if (isOwnLogin(id, me)) throw new UserFacingError("You can't deactivate your own account.");
  let wasDeactivated = login.deactivated;
  let saved = false;
  try {
    ({ wasDeactivated } = await userService.setDeactivated(id, deactivated));
    saved = true;
    await runUseCase(
      recordDeactivation,
      { userId: id, wasDeactivated, deactivated },
      staffActor(me)
    );
  } finally {
    // Better Auth saves the ban before the steps after it (signing them out, the old
    // password links), so one of those can fail with the change made: then what the
    // login is now decides, and the person's history and the super admins both hear
    // of it now, as trying again isn't a change.
    const changed =
      wasDeactivated !== deactivated && (saved || (await stateNow(id)) === deactivated);
    if (changed && !saved) {
      try {
        await runUseCase(
          recordDeactivation,
          { userId: id, wasDeactivated, deactivated },
          staffActor(me)
        );
      } catch {
        // The first error is the one to report; the alert below still goes.
      }
    }
    if (changed) {
      await tellSuperAdmins(me, {
        kind: deactivated ? "deactivated" : "reactivated",
        person: personOf(id, login),
        before: login.roles,
        after: login.roles,
      });
    }
  }
}

/**
 * Delete a login outright: only one with no history (loginHasNoRecords) and
 * not on an owner's team. Its guest record goes with it, by that record's
 * rules (deleteGuest), and its broker record when that has nothing on it
 * (deleteLogin), in one transaction with the login and its sessions. Logged
 * once, on whoever deleted it (person.deleted).
 */
export async function deleteUser(id: string): Promise<void> {
  const me = await assertCan({ user: ["delete"] });
  const login = await assertMayDeleteLogin(me, id);
  const guest = await findCustomerByUser(db, id);
  if (guest) await runUseCase(deleteGuest, { customerId: guest.id, userId: id }, staffActor(me));
  else await runUseCase(deleteLogin, { userId: id }, staffActor(me));
  await tellSuperAdmins(me, {
    kind: "deleted",
    person: personOf(id, login),
    before: login.roles,
    after: [],
  });
}
