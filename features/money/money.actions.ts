"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import { formatCents } from "@/shared/money";
import * as moneyDoor from "./money.data";

/** Money: thin wrappers over money.data.ts, which checks access and validates. */

/** Mark sent, for a guest's refund paid back by hand: it leaves To pay, and the trip's money moves. */
export async function markRefundSentAction(
  raw: unknown
): Promise<ActionResponse<{ tripId: string; amountCents: number; alreadySent: boolean }>> {
  try {
    const data = await moneyDoor.markHandRefundSent(raw);
    revalidatePath("/admin/money");
    revalidatePath("/admin");
    revalidatePath(`/admin/trips/${data.tripId}`);
    return {
      success: true,
      data,
      message: data.alreadySent ? "That refund was already marked sent." : `Marked ${formatCents(data.amountCents)} sent.`,
    };
  } catch (error) {
    return actionError(error, "Couldn't mark the refund sent.");
  }
}
