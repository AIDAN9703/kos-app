"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import { formatCents } from "@/shared/money";
import * as commissionDoor from "./commissions.data";

/** Commissions: thin wrappers over commissions.data.ts, which checks access and validates. */

export async function markCommissionsPaidAction(
  raw: unknown
): Promise<ActionResponse<{ paidCents: number; count: number }>> {
  try {
    const data = await commissionDoor.markCommissionsPaid(raw);
    revalidatePath("/admin/money");
    revalidatePath("/brokers/earnings");
    return { success: true, data, message: `Marked ${formatCents(data.paidCents)} paid.` };
  } catch (error) {
    return actionError(error, "Couldn't mark that paid.");
  }
}
