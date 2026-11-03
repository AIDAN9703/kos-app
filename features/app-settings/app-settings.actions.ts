"use server";

import { revalidatePath, updateTag } from "next/cache";

import * as settings from "@/features/app-settings/app-settings.data";
import { PUBLIC_BOATS_TAG } from "@/features/boats/boat.data";
import type { Policy } from "@/shared/domain/policy";
import { type ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/** Save one row of the settings screen (super admins). A thin wrapper over app-settings.data.ts. */
export async function updatePolicyAction(raw: unknown): Promise<ActionResponse<Policy>> {
  try {
    const saved = await settings.updatePolicy(raw);
    revalidatePath("/admin/settings");
    // The service fee is in every all-in price guests see: the boat pages,
    // the listing cards and search show the new one right away.
    updateTag(PUBLIC_BOATS_TAG);
    revalidatePath("/boats/[id]", "page");
    revalidatePath("/boats/search");
    return { success: true, data: saved };
  } catch (error) {
    return actionError(error, "Couldn't save the setting.");
  }
}
