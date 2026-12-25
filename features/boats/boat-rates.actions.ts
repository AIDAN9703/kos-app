"use server";

import { revalidatePath, updateTag } from "next/cache";

import * as boatRates from "@/features/boats/boat-rates.data";
import type { BoatsChangeResult } from "@/features/boats/boat-rates.types";
import { PUBLIC_BOATS_TAG } from "@/features/boats/boat.data";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/** Rates and booking settings (admins). Thin wrappers over boat-rates.data.ts. */

function revalidateBoats(boatIds: readonly string[]) {
  updateTag(PUBLIC_BOATS_TAG);
  revalidatePath("/admin/boats");
  revalidatePath("/boats/search");
  for (const boatId of boatIds) {
    revalidatePath(`/admin/boats/${boatId}`);
    revalidatePath(`/boats/${boatId}`);
  }
}

function boatIdOf(raw: unknown): string | null {
  const id = (raw as { boatId?: unknown } | null)?.boatId;
  return typeof id === "string" ? id : null;
}

export async function saveBoatRatesAction(raw: unknown): Promise<ActionResponse<null>> {
  try {
    await boatRates.saveBoatRates(raw);
    const boatId = boatIdOf(raw);
    if (boatId) revalidateBoats([boatId]);
    return { success: true, data: null, message: "Rates saved." };
  } catch (error) {
    return actionError(error, "Couldn't save the rates.");
  }
}

export async function saveBoatBookingSettingsAction(raw: unknown): Promise<ActionResponse<null>> {
  try {
    await boatRates.saveBoatBookingSettings(raw);
    const boatId = boatIdOf(raw);
    if (boatId) revalidateBoats([boatId]);
    return { success: true, data: null, message: "Booking settings saved." };
  } catch (error) {
    return actionError(error, "Couldn't save the booking settings.");
  }
}

/**
 * A change to the boats ticked on the Boats list. A success even when some
 * stay as they were: `failed` says which, and why.
 */
async function changeBoats(
  raw: unknown,
  door: (raw: unknown) => Promise<BoatsChangeResult>,
  problem: string
): Promise<ActionResponse<BoatsChangeResult>> {
  try {
    const result = await door(raw);
    const stayed = new Set(result.failed.map((f) => f.boatId));
    const { boatIds } = raw as { boatIds: string[] }; // the door checked it
    if (result.changed > 0) revalidateBoats(boatIds.filter((id) => !stayed.has(id)));
    return { success: true, data: result };
  } catch (error) {
    return actionError(error, problem);
  }
}

export async function setBoatsRegionAction(
  raw: unknown
): Promise<ActionResponse<BoatsChangeResult>> {
  return changeBoats(raw, boatRates.setBoatsRegion, "Couldn't move the boats.");
}

export async function putBoatsLiveAction(raw: unknown): Promise<ActionResponse<BoatsChangeResult>> {
  return changeBoats(raw, boatRates.putBoatsLive, "Couldn't put the boats live.");
}
