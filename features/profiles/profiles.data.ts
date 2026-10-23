import "server-only";

import { captainProfileService } from "@/features/profiles/captain-profile.service";
import { crewProfileService } from "@/features/profiles/crew-profile.service";
import { promoteCaptainFormSchema } from "@/features/profiles/promote-captain.validation";
import { promoteCrewFormSchema } from "@/features/profiles/promote-crew.validation";
import type { CrewOption } from "@/features/trips/trip-page.types";
import { recordRoleChange } from "@/features/users/use-cases";
import { staffActor } from "@/shared/lib/auth/actor";
import { UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";

/**
 * Crew data layer: making someone a captain or crew member (admins, which
 * grants the role, so it needs user:set-role), and the people staff can put
 * on a trip boat. The people themselves are on the users list; assigning
 * them to a trip is the trip page's (trip.data.ts), which re-checks each one.
 */

/** The role given, in the log (user.roles_changed, section 6), as the users page does. */
export async function promoteToCaptain(userId: string, raw: unknown): Promise<void> {
  const admin = await assertCan({ user: ["set-role"] });
  if (!isUuid(userId)) throw new UserFacingError("User not found", 404);
  const roles = await captainProfileService.promoteFromAdmin(
    userId,
    promoteCaptainFormSchema.parse(raw),
    admin.id
  );
  if (roles) await runUseCase(recordRoleChange, { userId, ...roles }, staffActor(admin));
}

export async function promoteToCrew(userId: string, raw: unknown): Promise<void> {
  const admin = await assertCan({ user: ["set-role"] });
  if (!isUuid(userId)) throw new UserFacingError("User not found", 404);
  const roles = await crewProfileService.promoteFromAdmin(userId, promoteCrewFormSchema.parse(raw));
  if (roles) await runUseCase(recordRoleChange, { userId, ...roles }, staffActor(admin));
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
 * Active captains and crew (an active profile and an active account), for
 * the trip page's pickers. Staff who assign them (trip:confirm) only.
 */
export async function getCrewOptions(): Promise<{ captains: CrewOption[]; crew: CrewOption[] }> {
  await assertCan({ trip: ["confirm"] });
  const captains = await captainProfileService.getCaptainsForAssignment();
  const crew = await crewProfileService.getCrewForAssignment();
  return { captains: captains.map(toOption), crew: crew.map(toOption) };
}
