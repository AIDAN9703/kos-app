"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as peopleDoor from "./people.data";

/**
 * People's actions: thin wrappers over people.data.ts, which checks access
 * and validates. Logins are added through features/users/user.actions.ts and
 * broker records through features/commissions/brokers.actions.ts.
 */

/** Add person, guest. Someone already known by that email or phone opens instead. */
export async function addGuestAction(raw: unknown): Promise<ActionResponse<{ customerId: string }>> {
  try {
    const { customerId, created } = await peopleDoor.addGuest(raw);
    revalidatePath("/admin/directory");
    return {
      success: true,
      data: { customerId },
      message: created ? "Guest added." : "They were already here: opening their page.",
    };
  } catch (error) {
    return actionError(error, "Couldn't add the guest.");
  }
}
