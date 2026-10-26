"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as replyDoor from "./reply.data";

/** The trip page's Reply: a thin wrapper over reply.data.ts, which checks access and validates. */
export async function replyToTripGuestAction(raw: unknown): Promise<ActionResponse<null>> {
  const tripId = (raw as { tripId?: unknown } | null)?.tripId;
  const sms = (raw as { channel?: unknown } | null)?.channel === "SMS";
  try {
    await replyDoor.replyToTripGuest(raw);
    if (typeof tripId === "string") {
      revalidatePath(`/admin/trips/${tripId}`);
      revalidatePath(`/brokers/trips/${tripId}`);
    }
    return { success: true, data: null, message: sms ? "Text sent." : "Email sent." };
  } catch (error) {
    return actionError(error, "Couldn't send the reply.");
  }
}
