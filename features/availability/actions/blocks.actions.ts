"use server";

import { revalidatePath } from "next/cache";

import * as availability from "@/features/availability/availability.data";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/** Staff blocks on a boat's calendar. Thin wrappers over availability.data.ts. */

function revalidateBoatCalendar(boatId: string) {
  revalidatePath(`/admin/boats/${boatId}`);
  revalidatePath(`/admin/boats/${boatId}/calendar`);
  revalidatePath(`/boats/${boatId}`);
  revalidatePath("/admin/calendar");
}

export async function addBoatBlockAction(raw: unknown): Promise<ActionResponse<{ blockId: string }>> {
  try {
    const result = await availability.addBoatBlock(raw);
    const boatId = (raw as { boatId?: unknown } | null)?.boatId;
    if (typeof boatId === "string") revalidateBoatCalendar(boatId);
    return { success: true, data: result, message: "Dates blocked." };
  } catch (error) {
    return actionError(error, "Couldn't block those dates.");
  }
}

export async function removeBoatBlockAction(blockId: string): Promise<ActionResponse<null>> {
  try {
    const { boatId } = await availability.removeBoatBlock(blockId);
    revalidateBoatCalendar(boatId);
    return { success: true, data: null, message: "Block removed." };
  } catch (error) {
    return actionError(error, "Couldn't remove the block.");
  }
}
