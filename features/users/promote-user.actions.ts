"use server";

import { revalidatePath } from "next/cache";

import type { Job } from "@/features/profiles/end-job.validation";
import * as crew from "@/features/profiles/profiles.data";
import { endJobMessage } from "@/features/profiles/upcoming-jobs";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/**
 * Make someone a captain or crew member, or stop it (admins). Thin wrappers
 * over profiles.data.ts. `setUpEmail`: Add person's next step, so a login
 * that hasn't signed in yet is then emailed how to sign in.
 */

/** A person's page may sit at their customer id, so every Directory page is refreshed. */
function revalidatePerson() {
  revalidatePath("/admin/directory", "layout");
}

/** "Captain profile saved.", and what happened to the set-up email. */
function savedMessage(saved: string, setUpEmail: crew.SetUpEmailSent): string {
  if (setUpEmail === "sent") return `${saved} We emailed them how to sign in.`;
  if (setUpEmail === "failed") {
    return `${saved} Their set-up email didn't go: send it from the ⋯ menu.`;
  }
  return saved;
}

export async function promoteUserToCaptainAction(
  userId: string,
  raw: unknown,
  setUpEmail = false
): Promise<ActionResponse<null>> {
  try {
    const sent = await crew.promoteToCaptain(userId, raw, setUpEmail);
    revalidatePerson();
    return { success: true, data: null, message: savedMessage("Captain profile saved.", sent) };
  } catch (error) {
    return actionError(error, "Failed to save the captain profile");
  }
}

export async function promoteUserToCrewAction(
  userId: string,
  raw: unknown,
  setUpEmail = false
): Promise<ActionResponse<null>> {
  try {
    const sent = await crew.promoteToCrew(userId, raw, setUpEmail);
    revalidatePerson();
    return { success: true, data: null, message: savedMessage("Crew profile saved.", sent) };
  } catch (error) {
    return actionError(error, "Failed to save the crew profile");
  }
}

/**
 * ⋯ Stop being a captain / Stop being crew. The message names the trips they
 * came off ("No longer a captain. Taken off KOS-1006: it needs a new
 * captain."); `trips` are those refs. Trips changed: every admin page is
 * refreshed (the trips, Needs you); otherwise the Directory's pages.
 */
export async function endJobAction(
  userId: string,
  job: Job
): Promise<ActionResponse<{ trips: string[] }>> {
  try {
    const { trips } = await crew.endJob({ userId, job });
    revalidatePath(trips.length > 0 ? "/admin" : "/admin/directory", "layout");
    return { success: true, data: { trips }, message: endJobMessage(job, trips) };
  } catch (error) {
    return actionError(
      error,
      job === "captain" ? "Couldn't stop them being a captain." : "Couldn't stop them being crew."
    );
  }
}
