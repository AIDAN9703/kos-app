"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as customerDoor from "./customers.data";

/** The customer screens' actions: thin wrappers over customers.data.ts, which checks access and validates. */

/** Saves one row of the customer page (name, email, phone, company, handle or notes). */
export async function updateCustomerAction(
  customerId: string,
  patch: Record<string, string | null>
): Promise<ActionResponse<null>> {
  try {
    await customerDoor.updateCustomer({ customerId, patch });
    revalidatePath("/admin/customers");
    revalidatePath(`/admin/customers/${customerId}`);
    return { success: true, data: null, message: "Customer updated." };
  } catch (error) {
    return actionError(error, "Couldn't save the customer.");
  }
}
