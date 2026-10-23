"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as boardDoor from "./trips-board.data";

/**
 * The trips board's actions: thin wrappers over trips-board.data.ts, which
 * checks access and validates. Each refreshes the boards and the trip's page
 * in both portals.
 */

function revalidateTrip(tripId: string) {
  revalidatePath("/admin/trips");
  revalidatePath(`/admin/trips/${tripId}`);
  revalidatePath("/brokers");
  revalidatePath(`/brokers/trips/${tripId}`);
}

export async function claimTripAction(tripId: string): Promise<ActionResponse<null>> {
  try {
    await boardDoor.claimTripFromBoard(tripId);
    revalidateTrip(tripId);
    return { success: true, data: null, message: "The trip is yours." };
  } catch (error) {
    return actionError(error, "Couldn't claim the trip.");
  }
}

/** Null unassigns. */
export async function assignTripAction(
  tripId: string,
  staffUserId: string | null
): Promise<ActionResponse<null>> {
  try {
    await boardDoor.assignTripFromBoard(tripId, staffUserId);
    revalidateTrip(tripId);
    return {
      success: true,
      data: null,
      message: staffUserId ? "Trip assigned." : "Trip unassigned.",
    };
  } catch (error) {
    return actionError(error, "Couldn't assign the trip.");
  }
}
