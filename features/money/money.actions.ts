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

/** Add other income or overhead: Financials and the Dashboard's take move. */
export async function addCompanyEntryAction(raw: unknown): Promise<ActionResponse<{ id: string }>> {
  try {
    const data = await moneyDoor.addCompanyEntry(raw);
    revalidatePath("/admin/money");
    revalidatePath("/admin");
    return { success: true, data };
  } catch (error) {
    return actionError(error, "Couldn't add it.");
  }
}

/** Remove a one-off entry entered by mistake. */
export async function voidCompanyEntryAction(raw: unknown): Promise<ActionResponse<null>> {
  try {
    await moneyDoor.voidCompanyEntry(raw);
    revalidatePath("/admin/money");
    revalidatePath("/admin");
    return { success: true, data: null };
  } catch (error) {
    return actionError(error, "Couldn't remove it.");
  }
}

/** Change a monthly amount from a month, or end it. */
export async function changeCompanyRecurringAction(raw: unknown): Promise<ActionResponse<null>> {
  try {
    await moneyDoor.changeCompanyRecurring(raw);
    revalidatePath("/admin/money");
    revalidatePath("/admin");
    return { success: true, data: null };
  } catch (error) {
    return actionError(error, "Couldn't change it.");
  }
}
