"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as brokerDoor from "./brokers.data";

/** Broker records: thin wrappers over brokers.data.ts, which checks access and validates. */

export async function createBrokerAction(raw: unknown): Promise<ActionResponse<{ brokerId: string }>> {
  try {
    const data = await brokerDoor.createBrokerRecord(raw);
    revalidatePath("/admin/people");
    return { success: true, data, message: "Broker added." };
  } catch (error) {
    return actionError(error, "Couldn't add the broker.");
  }
}

/** Saves one row of a broker's page. `personId` is the page it's on. */
export async function updateBrokerAction(
  personId: string,
  brokerId: string,
  patch: Record<string, unknown>
): Promise<ActionResponse<null>> {
  try {
    await brokerDoor.updateBrokerRecord(brokerId, patch);
    revalidatePath("/admin/people");
    revalidatePath(`/admin/people/${personId}`);
    return { success: true, data: null, message: "Saved." };
  } catch (error) {
    return actionError(error, "Couldn't save that change.");
  }
}
