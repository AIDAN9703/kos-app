"use server";

import * as freeBoats from "@/features/availability/free-boats.data";
import { parsePortal } from "@/features/trips/staff-portal";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import type { FreeBoatsResult } from "../fleet.types";

/**
 * Find a free boat, for the composer's Free boats as the slot changes. A thin
 * wrapper over free-boats.data.ts; `portal` is the page's ("broker" answers
 * as the broker portal shows it).
 */
export async function findFreeBoatsAction(
  raw: unknown,
  portal?: unknown
): Promise<ActionResponse<FreeBoatsResult>> {
  try {
    return { success: true, data: await freeBoats.findFreeBoats(raw, parsePortal(portal)) };
  } catch (error) {
    return actionError(error, "Couldn't find free boats.");
  }
}
