"use server";

import { revalidatePath, updateTag } from "next/cache";
import * as regions from "@/features/settings/regions.data";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/** Settings > Regions (super admins). Thin wrappers over regions.data.ts. */

/** Every region picker reads the cached list: expire it now. */
function regionsChanged() {
  updateTag(regions.REGIONS_CACHE_TAG);
  revalidatePath("/admin/settings/regions");
}

/** The On/Off switch: { regionId, active }. */
export async function setRegionActiveAction(raw: unknown): Promise<ActionResponse<null>> {
  try {
    await regions.setRegionActive(raw);
    regionsChanged();
    return { success: true, data: null };
  } catch (error) {
    return actionError(error, "Couldn't change the region.");
  }
}

/** The side sheet: { regionId (null adds one), name, timezone, seasonFrom, seasonTo }. */
export async function saveRegionAction(raw: unknown): Promise<ActionResponse<null>> {
  try {
    await regions.saveRegion(raw);
    regionsChanged();
    return { success: true, data: null };
  } catch (error) {
    return actionError(error, "Couldn't save the region.");
  }
}
