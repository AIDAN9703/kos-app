"use server";

import { revalidatePath } from "next/cache";

import * as profiles from "@/features/profiles/profiles.data";
import type { CaptainDetailsInput } from "@/features/profiles/captain-details.validation";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/** A captain's details (admins). A thin wrapper over profiles.data.ts, which checks and validates. */
export async function updateCaptainDetailsAction(
  userId: string,
  input: CaptainDetailsInput
): Promise<ActionResponse<null>> {
  try {
    await profiles.updateCaptainDetails(userId, input);
    // A person's page may sit at their customer id, so every Directory page is refreshed.
    revalidatePath("/admin/directory", "layout");
    return { success: true, data: null, message: "Saved." };
  } catch (error) {
    return actionError(error, "Couldn't save the captain's details.");
  }
}
