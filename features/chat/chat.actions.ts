"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as chatDoor from "./chat.data";

/**
 * After a write the portals read again: the thread, the inboxes and the
 * Messages counts, the guest's profile and the team's admin and broker
 * portals alike. With Realtime the open pages, the writer's included,
 * already have it on their live queries; this keeps a page whose stream
 * isn't up (no Realtime here, or an origin it doesn't allow) from falling
 * behind.
 */
function refreshPortals() {
  revalidatePath("/admin", "layout");
  revalidatePath("/brokers", "layout");
  revalidatePath("/profile", "layout");
}

/** Sends a message; `txid` is what the thread waits to see come back live. */
export async function sendChatMessageAction(
  raw: unknown
): Promise<ActionResponse<{ txid: string | null }>> {
  try {
    const sent = await chatDoor.sendMessage(raw);
    refreshPortals();
    return { success: true, data: sent };
  } catch (error) {
    return actionError(error, "Couldn't send the message.");
  }
}

/** Marks the open thread read for this side. */
export async function markChatReadAction(raw: unknown): Promise<ActionResponse<never>> {
  try {
    await chatDoor.markRead(raw);
    refreshPortals();
    return { success: true };
  } catch (error) {
    return actionError(error, "Couldn't mark the messages read.");
  }
}
