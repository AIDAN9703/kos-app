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

/**
 * Add person, guest. Someone already known by that email or phone opens
 * instead, and so does someone who is only on the mailing list: the Directory
 * lists them from their first trip or lead.
 */
export async function addGuestAction(
  raw: unknown
): Promise<ActionResponse<{ customerId: string }>> {
  try {
    const { customerId, created, listOnly } = await peopleDoor.addGuest(raw);
    revalidatePath("/admin/directory");
    return {
      success: true,
      data: { customerId },
      message: created
        ? "Guest added."
        : listOnly
          ? "They were already on the mailing list: opening their page."
          : "They were already here: opening their page.",
    };
  } catch (error) {
    return actionError(error, "Couldn't add the guest.");
  }
}

/** The person page's Marketing email row: Unsubscribe. The Mailing list and a campaign's audience count them too. */
export async function unsubscribePersonAction(customerId: string): Promise<ActionResponse<null>> {
  try {
    await peopleDoor.unsubscribePerson({ customerId });
    revalidatePath("/admin/directory");
    revalidatePath(`/admin/directory/${customerId}`);
    revalidatePath("/admin/marketing/mailing-list");
    revalidatePath("/admin/marketing/campaigns", "layout");
    return { success: true, data: null, message: "Unsubscribed." };
  } catch (error) {
    return actionError(error, "Couldn't unsubscribe them.");
  }
}
