"use server";

import { unstable_rethrow } from "next/navigation";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import { getCaptainChoices } from "./crew.data";
import type { CaptainChoicesVM } from "./crew.types";

/** The captain picker's list, read when it opens. Assigning is the trip page's assignCaptainAction. */
export async function captainChoicesAction(
  tripBoatId: string
): Promise<ActionResponse<CaptainChoicesVM>> {
  try {
    return { success: true, data: await getCaptainChoices({ tripBoatId }) };
  } catch (error) {
    unstable_rethrow(error);
    return actionError(error, "Couldn't load the captains.");
  }
}
