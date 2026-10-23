"use server";

import { revalidatePath } from "next/cache";

import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as myTrips from "./my-trips.data";
import type { CheckoutReturn } from "./my-trips.types";

/**
 * The guest's trip page, from the browser: checking a return from Stripe
 * again (a checkout can still be finishing when the guest lands back).
 * Thin wrappers over my-trips.data.ts.
 */

/** Where the guest's checkout stands now; refreshes the trip page when it has landed. */
export async function checkCheckoutReturnAction(
  tripId: string,
  sessionId: string
): Promise<ActionResponse<CheckoutReturn>> {
  try {
    const { state, receipt } = await myTrips.returnFromCheckout(tripId, sessionId);
    if (state === "paid" || state === "clearing") {
      revalidatePath(`/profile/trips/${tripId}`);
      revalidatePath("/profile", "layout");
    }
    return { success: true, data: { state, receipt } };
  } catch (error) {
    return actionError(error, "We couldn't check your payment. Please reload the page.");
  }
}
