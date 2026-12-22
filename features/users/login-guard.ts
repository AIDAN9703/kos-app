import type { Role } from "@/shared/lib/auth/permissions";
import { isTeamLogin } from "./user-roles.constants";

/**
 * Who may change someone's login (its email, phone and name, a password
 * email, deactivating it). Shared by the doors (user.data.ts) and the person
 * page, so the page offers only what the door allows. Pure.
 */

/**
 * Whether an id sent with a request is the signed-in person's own login. A
 * login id is a uuid, which the database matches in any case, so `ABC…`
 * finds the same login as `abc…`: always compared in one case, never as
 * typed, or a door's "never your own" could be stepped round in capitals.
 */
export function isOwnLogin(id: string, me: { id: string }): boolean {
  return id.toLowerCase() === me.id.toLowerCase();
}

/**
 * Whether `me` is kept out of someone else's login. A staff or broker login
 * (isTeamLogin) is a super admin's (team:manage). One on an owner's team
 * (not KOS fleet's) needs owner:members, which admins hold, as it decides
 * who sees an owner's money: a new email and a password link to it would
 * open that owner's portal. Your own is always yours.
 */
export function loginLockedFor(p: {
  isSelf: boolean;
  /** team:manage */
  mayManageTeam: boolean;
  /** owner:members */
  mayManageOwnerTeams: boolean;
  roles: readonly Role[];
  onOwnerTeam: boolean;
}): boolean {
  if (p.isSelf) return false;
  return (isTeamLogin(p.roles) && !p.mayManageTeam) || (p.onOwnerTeam && !p.mayManageOwnerTeams);
}

/**
 * Whether `me` is kept from making this login a captain or crew, or
 * stopping it (CREW_JOBS). Whoever holds user:set-role (admins and super
 * admins) isn't, on any login, as before. Anyone else who gives the jobs
 * (Operations) is kept from their own login, a staff or broker login, and
 * one on an owner's team (loginLockedFor): giving or taking a role there,
 * or the set-up email that follows, would be changing a login that isn't
 * theirs to change.
 */
export function crewJobsLockedFor(
  p: Parameters<typeof loginLockedFor>[0] & {
    /** user:set-role */
    maySetRoles: boolean;
  }
): boolean {
  if (p.maySetRoles) return false;
  return p.isSelf || loginLockedFor({ ...p, isSelf: false });
}

/**
 * Whether saving `typed` changes the email a login signs in with, compared
 * the way the save stores it (trimmed, lower case). Undefined: not on the
 * form, so no change.
 */
export function emailWouldChange(stored: string, typed: string | undefined): boolean {
  return typed !== undefined && typed.trim().toLowerCase() !== stored;
}
