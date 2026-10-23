"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import type { CustomerOption } from "./customer.types";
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

/** The trip composer's customer picker: matches the email, the phone digits or the name. */
export async function searchCustomersAction(text: string): Promise<ActionResponse<CustomerOption[]>> {
  try {
    return { success: true, data: await customerDoor.searchCustomersForComposer(text) };
  } catch (error) {
    return actionError(error, "Couldn't search customers.");
  }
}
