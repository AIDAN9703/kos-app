"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as dashboardDoor from "./dashboard.data";

/** The Dashboard: thin wrappers over dashboard.data.ts, which checks access and validates. */

/** Hide money on the Dashboard, or show it again: this browser only. The page redraws with it. */
export async function setHideMoneyAction(raw: unknown): Promise<ActionResponse<{ hide: boolean }>> {
  try {
    const data = await dashboardDoor.setHideMoney(raw);
    revalidatePath("/admin");
    return { success: true, data };
  } catch (error) {
    return actionError(error, "Couldn't change that.");
  }
}
