import "server-only";

import { captainDetailsSchema } from "@/features/profiles/captain-details.validation";
import { captainProfileService } from "@/features/profiles/captain-profile.service";
import { crewProfileService } from "@/features/profiles/crew-profile.service";
import { endJobSchema } from "@/features/profiles/end-job.validation";
import { promoteCaptainFormSchema } from "@/features/profiles/promote-captain.validation";
import { promoteCrewFormSchema } from "@/features/profiles/promote-crew.validation";
import type { CrewOption } from "@/features/trips/trip-page.types";
import { takeOffUpcoming } from "@/features/trips/use-cases";
import { OWNER_MEMBERS } from "@/features/owner-accounts/domain/staff-access";
import { recordRoleChange } from "@/features/users/use-cases";
import { crewJobsLockedFor, isOwnLogin } from "@/features/users/login-guard";
import { removeUserRole } from "@/features/users/user-access.service";
import { CREW_JOBS } from "@/features/users/user-roles.constants";
import { userService } from "@/features/users/user.service";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { staffActor } from "@/shared/lib/auth/actor";
import { EDIT_CAPTAIN_COST } from "@/shared/lib/auth/money-access";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { isLoginId } from "@/shared/lib/utils/general-utils";

/**
 * Crew data layer: making someone a captain or crew member and stopping it
 * (CREW_JOBS: the team who add people and put captains and crew on trips,
 * admins, super admins and Operations; the role given is always captain or
 * crew, so it isn't user:set-role, which is Access's; Operations only on a
 * login that isn't their own, a staff or broker one, or on an owner's team,
 * assertMayGiveJobs; after Add person, it also sends the new login its
 * set-up email), a captain's details (the team
 * who edit logins: user:update), and the people staff can put on a trip
 * boat. The people themselves are on the Directory list; assigning them to a
 * trip is the trip page's (trip.data.ts), which re-checks each one.
 */

/**
 * `me` gives the jobs (CREW_JOBS) and may on this login (crewJobsLockedFor):
 * an admin on any login, as before; Operations not on their own, a staff or
 * broker login, or one on an owner's team. Before anything is written, so a
 * refusal changes nothing (no trips taken off, no set-up email).
 */
async function assertMayGiveJobs(userId: string): Promise<SessionUser> {
  const me = await assertCan(CREW_JOBS);
  if (!isLoginId(userId)) throw new UserFacingError("User not found", 404);
  const login = await userService.loginGuardOf(userId);
  if (!login) throw new UserFacingError("User not found", 404);
  const locked = crewJobsLockedFor({
    isSelf: isOwnLogin(userId, me),
    maySetRoles: can(me, { user: ["set-role"] }),
    mayManageTeam: can(me, { team: ["manage"] }),
    mayManageOwnerTeams: can(me, OWNER_MEMBERS),
    roles: login.roles,
    onOwnerTeam: login.onOwnerTeam,
  });
  if (locked) {
    throw new AccessDenied(
      "Only an admin can make this person a captain or crew, or stop it. Ask an admin."
    );
  }
  return me;
}

/**
 * After Add person made a captain or crew login and the profile is saved
 * (`setUpEmail`): a login that hasn't signed in yet is sent its set-up email
 * now, so it names the role just given. "failed" when that send failed; the
 * profile is saved either way, and the ⋯ menu's "Send set-up email" sends it.
 */
export type SetUpEmailSent = "sent" | "failed" | null;

async function setUpEmailAfterProfile(userId: string, asked: boolean): Promise<SetUpEmailSent> {
  if (!asked) return null;
  try {
    return (await userService.sendSetUpEmail(userId)) ? "sent" : null;
  } catch (error) {
    console.error("[promote] set-up email failed", error);
    return "failed";
  }
}

/** The role given, in the log (user.roles_changed, section 6), as the users page does. */
export async function promoteToCaptain(
  userId: string,
  raw: unknown,
  setUpEmail = false
): Promise<SetUpEmailSent> {
  const admin = await assertMayGiveJobs(userId);
  const input = parseOrThrow(promoteCaptainFormSchema, raw);
  const roles = await captainProfileService.promoteFromAdmin(userId, input, admin.id);
  if (!roles) throw new UserFacingError("User not found", 404);
  await runUseCase(recordRoleChange, { userId, ...roles }, staffActor(admin));
  return setUpEmailAfterProfile(userId, setUpEmail);
}

export async function promoteToCrew(
  userId: string,
  raw: unknown,
  setUpEmail = false
): Promise<SetUpEmailSent> {
  const admin = await assertMayGiveJobs(userId);
  const roles = await crewProfileService.promoteFromAdmin(
    userId,
    parseOrThrow(promoteCrewFormSchema, raw)
  );
  if (!roles) throw new UserFacingError("User not found", 404);
  await runUseCase(recordRoleChange, { userId, ...roles }, staffActor(admin));
  return setUpEmailAfterProfile(userId, setUpEmail);
}

/**
 * ⋯ Stop being a captain / Stop being crew (CREW_JOBS: whoever makes captains
 * and crew, on a login they may (assertMayGiveJobs); it takes people off
 * trips, which is trip:confirm's). In this order, because the role is
 * written outside the use case's transaction (removeUserRole): one use
 * case takes them off their upcoming trips (listUpcomingJobBoats) and sets
 * the profile INACTIVE, keeping the license and notes; then the role goes;
 * then the change is logged ("Roles changed: removed Captain"). If the role
 * write fails, they're off the trips and INACTIVE but keep the role, so the
 * ⋯ menu still offers Stop and trying again finishes it. Returns the trips
 * they came off ("KOS-1006"), as the use case found them under its locks.
 */
export async function endJob(raw: unknown): Promise<{ trips: string[] }> {
  await assertCan(CREW_JOBS);
  const { userId, job } = parseOrThrow(endJobSchema, raw);
  const admin = await assertMayGiveJobs(userId);
  const actor = staffActor(admin);
  const { trips } = await runUseCase(takeOffUpcoming, { userId, job }, actor);
  const roles = await removeUserRole(userId, job);
  if (!roles) throw new UserFacingError("User not found", 404);
  await runUseCase(recordRoleChange, { userId, ...roles }, actor);
  return { trips: trips.map(formatTripRef) };
}

/**
 * Change a captain's details from their person page (schema review 4.1):
 * the license, max passengers, the usual trip cost and staff notes, one row
 * at a time. The team who edit logins (user:update); the usual trip cost is
 * KOS's economics (EDIT_CAPTAIN_COST). The expiry is a day ("2027-03-31").
 */
export async function updateCaptainDetails(userId: string, raw: unknown): Promise<void> {
  const me = await assertCan({ user: ["update"] });
  if (!isLoginId(userId)) throw new UserFacingError("User not found", 404);
  const patch = parseOrThrow(captainDetailsSchema, raw);
  // What KOS usually pays them is KOS's economics: changed as a trip's costs are (setTripCosts).
  if (patch.defaultTripCostCents !== undefined && !can(me, EDIT_CAPTAIN_COST)) {
    throw new AccessDenied("Only an admin can change what KOS usually pays a captain.");
  }
  await captainProfileService.updateDetails(userId, patch);
}

function toOption(p: {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
}): CrewOption {
  const name = [p.firstName, p.lastName].filter(Boolean).join(" ").trim();
  return { userId: p.id, name: name || p.email, email: p.email };
}

/**
 * Active crew (an active profile and an active account), for the trip page's
 * crew picker. Captains come from the Captain picker's own door
 * (features/crew). The team, who assign them (trip:confirm), only.
 */
export async function getCrewOptions(): Promise<CrewOption[]> {
  await assertCan({ trip: ["confirm"] });
  const crew = await crewProfileService.getCrewForAssignment();
  return crew.map(toOption);
}
