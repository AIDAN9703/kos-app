"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as customerDoor from "./customers.data";

/** The customer rows' actions: thin wrappers over customers.data.ts, which checks access and validates. */

/** Saves one row of the customer page (name, email, phone, company, handle or notes). */
export async function updateCustomerAction(
  customerId: string,
  patch: Record<string, string | null>
): Promise<ActionResponse<null>> {
  try {
    await customerDoor.updateCustomer({ customerId, patch });
    revalidatePath("/admin/people");
    revalidatePath(`/admin/people/${customerId}`);
    return { success: true, data: null, message: "Customer updated." };
  } catch (error) {
    return actionError(error, "Couldn't save the customer.");
  }
}

/**
 * The person page's Broker row (a super admin's): move the guest to another
 * broker, or unlink them (null: KOS's guest). Their trips and leads so far
 * don't move.
 */
export async function setClientBrokerAction(
  customerId: string,
  brokerId: string | null
): Promise<ActionResponse<null>> {
  try {
    const { changed } = await customerDoor.setClientBroker({ customerId, brokerId });
    revalidatePath("/admin/people");
    revalidatePath(`/admin/people/${customerId}`);
    return {
      success: true,
      data: null,
      message: !changed
        ? "Nothing changed."
        : brokerId
          ? "Moved. Their new trips and leads go to that broker."
          : "Unlinked. They're KOS's guest now.",
    };
  } catch (error) {
    return actionError(error, "Couldn't change their broker.");
  }
}

/**
 * The person page's ⋯ Delete on a guest record (with their login, when they
 * have one). Every People page is refreshed: the person's page may sit at
 * their login's id too.
 */
export async function deleteGuestAction(customerId: string): Promise<ActionResponse<null>> {
  try {
    await customerDoor.deleteGuest({ customerId });
    revalidatePath("/admin/people", "layout");
    return { success: true, data: null, message: "Deleted." };
  } catch (error) {
    return actionError(error, "Couldn't delete them.");
  }
}
