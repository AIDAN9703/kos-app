import "server-only";

import { db } from "@/database/client";
import { findCustomerByUser } from "@/features/customers/queries/customers.reads";
import { deleteGuest, linkCustomerToUser } from "@/features/customers/use-cases";
import { OWNER_MEMBERS } from "@/features/owner-accounts/domain/staff-access";
import { deleteLogin, recordRoleChange } from "@/features/users/use-cases";
import { recordDeactivation } from "@/features/users/use-cases/record-deactivation";
import { recordLoginDetailsChange } from "@/features/users/use-cases/record-login-details-change";
import { emailWouldChange, loginLockedFor } from "@/features/users/login-guard";
import type { PasswordEmail } from "@/features/users/sign-in-state";
import { isTeamLogin, type AssignableRole } from "@/features/users/user-roles.constants";
import { userService } from "@/features/users/user.service";
import {
  assignableRolesSchema,
  createUserSchema,
  updateUserDetailsSchema,
  type CreateUserInput,
  type UpdateUserDetailsInput,
} from "@/features/users/user.validation";
import { staffActor } from "@/shared/lib/auth/actor";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, invalidFieldsFrom, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";

/**
 * Logins (admins): a person's account on their People page, and changes to
 * it. Each function checks Better Auth's user permissions (get, create,
 * update, set-email, set-role, ban, delete). The team's logins are a super
 * admin's (team:manage): their access, adding one, and changing a staff or
 * broker login. The login of someone on an owner's team needs owner:members
 * (admins hold it) (assertMayChangeLogin, loginLockedFor). Changing the email
 * a login signs in with needs set-email as well as update. People manage their own
 * accounts through profile.data.ts instead. The People list and the person page read through
 * features/people/people.data.ts.
 *
 * Every role change is logged, and granting the broker role gives them a
 * broker row (recordRoleChange); so is every deactivation and reactivation
 * (recordDeactivation), and every change staff make to a login's email,
 * phone or name (recordLoginDetailsChange). A new account is linked to its customer
 * (linkCustomerToUser), which happens only once the email is verified.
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
  if (!isUuid(id)) throw new UserFacingError("User not found", 404);
}

/**
 * `me` may change this login: their own, someone else's staff or broker one
 * only with team:manage, and one on an owner's team only with owner:members
 * (loginLockedFor), so an admin can't take over a founder's account, nor
 * staff without owner:members an owner's and its money in the portal (a new
 * email, then a password link to it). Returns the
 * login's email as stored. `forDelete`: a delete leaves an owner's team to
 * the delete's own rule, which refuses every such login ("remove them there
 * first").
 */
async function assertMayChangeLogin(
  me: SessionUser,
  id: string,
  { forDelete = false }: { forDelete?: boolean } = {}
): Promise<{ email: string }> {
  requireUserId(id);
  const login = await userService.loginGuardOf(id);
  if (!login) throw new UserFacingError("User not found", 404);
  const locked = loginLockedFor({
    isSelf: id === me.id,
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
  return { email: login.email };
}

/**
 * `me` may delete this login (with a guest record of theirs, customers.data.ts
 * too): user:delete, someone else's staff or broker login only a super
 * admin's (assertMayChangeLogin), and never their own.
 */
export async function assertMayDeleteLogin(me: SessionUser, id: string): Promise<void> {
  if (!can(me, { user: ["delete"] })) throw new AccessDenied("Only the KOS team can do that.");
  await assertMayChangeLogin(me, id, { forDelete: true });
  if (id === me.id) throw new UserFacingError("You can't delete your own account here.");
}

// ============================================================================
// WRITES
// ============================================================================

/**
 * Create an account. Staff and brokers are emailed how to sign in straight
 * away (the set-up email, which names the roles the account was made with).
 * A login with no team role is a captain or crew member from Add person,
 * whose profile their page opens next: saving it sends the email
 * (promoteToCaptain, promoteToCrew), so it says captain or crew. Returns its
 * id and whether it was emailed. The account and the email are done before
 * the follow-ups run, so a follow-up that fails doesn't fail the create:
 * `accessIncomplete` says their roles' log line and broker row didn't save
 * (saving their access again redoes both). The customer link is retried by
 * itself when they verify.
 */
export async function createUser(
  input: CreateUserInput
): Promise<{ id: string; emailed: boolean; accessIncomplete: boolean }> {
  const me = await assertCan({ user: ["create"] });
  const parsed = createUserSchema.safeParse(input);
  if (!parsed.success) throw invalidFieldsFrom(parsed.error);
  // Every assignable role is the team's.
  if (parsed.data.roles.length > 0 && !can(me, { team: ["manage"] })) {
    throw new AccessDenied("Only a super admin can add staff and brokers.");
  }
  const { id, email } = await userService.createUser(parsed.data);
  const emailed = parsed.data.roles.length > 0;
  if (emailed) await userService.sendPasswordEmail(email);

  let accessIncomplete = false;
  if (parsed.data.roles.length > 0) {
    try {
      await recordRoles(me, id, [], parsed.data.roles);
    } catch (error) {
      console.error("[createUser] roles follow-up failed", error);
      accessIncomplete = true;
    }
  }
  try {
    // Links only a verified email; a new account's isn't yet, so this is
    // usually a no-op and the link happens when they verify (auth hooks).
    await runUseCase(linkCustomerToUser, { userId: id }, staffActor(me));
  } catch (error) {
    console.error("[createUser] customer link failed", error);
  }
  return { id, emailed, accessIncomplete };
}

/**
 * Change a person's name, email or phone (one row of their page). A new
 * email to sign in with needs user:set-email too: it's how a login is taken
 * over (a password link goes to it next). The same email in other capitals
 * isn't a change.
 */
export async function updateUserDetails(id: string, input: UpdateUserDetailsInput): Promise<void> {
  const me = await assertCan({ user: ["update"] });
  const login = await assertMayChangeLogin(me, id);
  const parsed = updateUserDetailsSchema.safeParse(input);
  if (!parsed.success) throw invalidFieldsFrom(parsed.error);
  if (emailWouldChange(login.email, parsed.data.email) && !can(me, { user: ["set-email"] })) {
    throw new AccessDenied("Only an admin can change the email someone signs in with.");
  }
  const { changes } = await userService.updateDetails(id, parsed.data);
  await runUseCase(recordLoginDetailsChange, { userId: id, changes }, staffActor(me));
}

/**
 * Set someone's staff role (Admin, Super admin, Operations, Finance,
 * Marketing) and broker access (super admins). You
 * can't take away your own admin or super admin, so a super admin is always
 * left: only a super admin can take it from someone else.
 */
export async function setUserAccess(id: string, roles: AssignableRole[]): Promise<void> {
  const me = await assertCan({ user: ["set-role"] });
  if (!can(me, { team: ["manage"] })) {
    throw new AccessDenied("Only a super admin can change someone's access.");
  }
  requireUserId(id);
  const picked = assignableRolesSchema.parse(roles);
  if (id === me.id && !picked.includes("superadmin")) {
    throw new UserFacingError("You can't remove your own super admin access.");
  }
  const { before, after } = await userService.setAssignableRoles(id, picked);
  await recordRoles(me, id, before, after);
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
  await assertMayChangeLogin(me, id);
  if (id === me.id) throw new UserFacingError("You can't deactivate your own account.");
  const { wasDeactivated } = await userService.setDeactivated(id, deactivated);
  await runUseCase(recordDeactivation, { userId: id, wasDeactivated, deactivated }, staffActor(me));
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
  await assertMayDeleteLogin(me, id);
  const guest = await findCustomerByUser(db, id);
  if (guest) await runUseCase(deleteGuest, { customerId: guest.id, userId: id }, staffActor(me));
  else await runUseCase(deleteLogin, { userId: id }, staffActor(me));
}
