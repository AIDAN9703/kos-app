"use server";

import { revalidatePath } from "next/cache";
import * as data from "@/features/offers/offers.data";
import type { OfferFormInput } from "@/features/offers/offers.validation";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/** Making and changing offers (admins). Thin wrappers over offers.data.ts. */

const OFFERS = "/admin/marketing/offers";

function revalidateOffer(offerId: string) {
  revalidatePath(OFFERS);
  revalidatePath(`${OFFERS}/${offerId}`);
}

export async function createOffer(
  fields: OfferFormInput
): Promise<ActionResponse<{ offerId: string }>> {
  try {
    const made = await data.createOffer(fields);
    revalidateOffer(made.offerId);
    return { success: true, data: made };
  } catch (error) {
    return actionError(error, "Couldn't create the offer. Try again.");
  }
}

export async function changeOffer(input: {
  offerId: string;
  fields: OfferFormInput;
}): Promise<ActionResponse<null>> {
  try {
    await data.changeOffer(input);
    revalidateOffer(input.offerId);
    return { success: true, data: null };
  } catch (error) {
    return actionError(error, "Couldn't save the offer. Try again.");
  }
}

export async function turnOffer(input: {
  offerId: string;
  on: boolean;
}): Promise<ActionResponse<null>> {
  try {
    await data.turnOffer(input);
    revalidateOffer(input.offerId);
    return { success: true, data: null };
  } catch (error) {
    return actionError(
      error,
      `Couldn't ${input.on ? "activate" : "deactivate"} the offer. Try again.`
    );
  }
}

export async function deleteOffer(input: { offerId: string }): Promise<ActionResponse<null>> {
  try {
    await data.deleteOffer(input);
    // Not its own page: the form is leaving it, and it would render as not found first.
    revalidatePath(OFFERS);
    return { success: true, data: null };
  } catch (error) {
    return actionError(error, "Couldn't delete the offer. Try again.");
  }
}
