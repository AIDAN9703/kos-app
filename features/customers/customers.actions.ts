"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as customerDoor from "./customers.data";
import { SamePersonQuestion, type ListedPerson } from "./domain/same-person";

/** The customer rows' actions: thin wrappers over customers.data.ts, which checks access and validates. */

/**
 * Saves one row of the customer page (name, email, phone, company, handle or
 * notes). `samePerson`: nothing was saved, because someone on the mailing list
 * has that email. When staff say it's the same person, it's sent again with
 * that record's id as `samePersonAs`, and the two become one.
 */
export async function updateCustomerAction(
  customerId: string,
  patch: Record<string, string | null>,
  samePersonAs?: string
): Promise<ActionResponse<null> & { samePerson?: ListedPerson }> {
  try {
    await customerDoor.updateCustomer({ customerId, patch, samePersonAs });
    revalidatePath("/admin/directory");
    revalidatePath(`/admin/directory/${customerId}`);
    // The Mailing list's rows show a guest's name and email.
    revalidatePath("/admin/marketing/mailing-list");
    return { success: true, data: null, message: "Guest updated." };
  } catch (error) {
    if (error instanceof SamePersonQuestion) {
      return { success: false, error: error.message, samePerson: error.listed };
    }
    return actionError(error, "Couldn't save the guest.");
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
    revalidatePath("/admin/directory");
    revalidatePath(`/admin/directory/${customerId}`);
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
 * have one). Every Directory page is refreshed (the person's page may sit at
 * their login's id too), and the Mailing list, which loses their row.
 */
export async function deleteGuestAction(customerId: string): Promise<ActionResponse<null>> {
  try {
    await customerDoor.deleteGuest({ customerId });
    revalidatePath("/admin/directory", "layout");
    revalidatePath("/admin/marketing/mailing-list");
    return { success: true, data: null, message: "Deleted." };
  } catch (error) {
    return actionError(error, "Couldn't delete them.");
  }
}
