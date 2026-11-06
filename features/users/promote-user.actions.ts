"use server";

import { revalidatePath } from "next/cache";

import * as crew from "@/features/profiles/profiles.data";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/**
 * Make someone a captain or crew member (admins). Thin wrappers over
 * profiles.data.ts. `setUpEmail`: Add person's next step, so a login that
 * hasn't signed in yet is then emailed how to sign in.
 */

/** A person's page may sit at their customer id, so every People page is refreshed. */
function revalidatePerson() {
  revalidatePath("/admin/people", "layout");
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
