import "server-only";

import { captainDetailsSchema } from "@/features/profiles/captain-details.validation";
import { captainProfileService } from "@/features/profiles/captain-profile.service";
import { crewProfileService } from "@/features/profiles/crew-profile.service";
import { promoteCaptainFormSchema } from "@/features/profiles/promote-captain.validation";
import { promoteCrewFormSchema } from "@/features/profiles/promote-crew.validation";
import type { CrewOption } from "@/features/trips/trip-page.types";
import { recordRoleChange } from "@/features/users/use-cases";
import { userService } from "@/features/users/user.service";
import { staffActor } from "@/shared/lib/auth/actor";
import { parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";

/**
 * Crew data layer: making someone a captain or crew member (admins, which
 * grants the role, so it needs user:set-role; after Add person, it also sends
 * the new login its set-up email), a captain's details (admins,
 * who edit logins: user:update), and the people staff can put on a trip
 * boat. The people themselves are on the People list; assigning them to a
 * trip is the trip page's (trip.data.ts), which re-checks each one.
 */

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
  const admin = await assertCan({ user: ["set-role"] });
  if (!isUuid(userId)) throw new UserFacingError("User not found", 404);
  const roles = await captainProfileService.promoteFromAdmin(
    userId,
    promoteCaptainFormSchema.parse(raw),
    admin.id
  );
  if (roles) await runUseCase(recordRoleChange, { userId, ...roles }, staffActor(admin));
  return setUpEmailAfterProfile(userId, setUpEmail);
}

export async function promoteToCrew(
  userId: string,
  raw: unknown,
  setUpEmail = false
): Promise<SetUpEmailSent> {
  const admin = await assertCan({ user: ["set-role"] });
  if (!isUuid(userId)) throw new UserFacingError("User not found", 404);
  const roles = await crewProfileService.promoteFromAdmin(userId, promoteCrewFormSchema.parse(raw));
  if (roles) await runUseCase(recordRoleChange, { userId, ...roles }, staffActor(admin));
  return setUpEmailAfterProfile(userId, setUpEmail);
}

/**
 * Change a captain's details from their person page (schema review 4.1):
 * the license, max passengers, the usual trip cost and staff notes, one row
 * at a time. Admins only. The expiry is a day ("2027-03-31").
 */
export async function updateCaptainDetails(userId: string, raw: unknown): Promise<void> {
  await assertCan({ user: ["update"] });
  if (!isUuid(userId)) throw new UserFacingError("User not found", 404);
  const patch = parseOrThrow(captainDetailsSchema, raw);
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
