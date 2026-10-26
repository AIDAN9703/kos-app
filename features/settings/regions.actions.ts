"use server";

import { revalidatePath, updateTag } from "next/cache";
import * as regions from "@/features/settings/regions.data";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/** Settings > Regions' switch (admins). A thin wrapper over regions.data.ts. */
export async function setRegionActiveAction(raw: unknown): Promise<ActionResponse<null>> {
  try {
    await regions.setRegionActive(raw);
    // Every region picker reads the cached list: expire it now.
    updateTag(regions.REGIONS_CACHE_TAG);
    revalidatePath("/admin/settings/regions");
    return { success: true, data: null };
  } catch (error) {
    return actionError(error, "Couldn't change the region.");
  }
}
