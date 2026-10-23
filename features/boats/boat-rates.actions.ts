"use server";

import { revalidatePath, updateTag } from "next/cache";

import * as boatRates from "@/features/boats/boat-rates.data";
import { PUBLIC_BOATS_TAG } from "@/features/boats/boat.data";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/** Rates and booking settings (admins). Thin wrappers over boat-rates.data.ts. */

function revalidateBoat(boatId: string) {
  updateTag(PUBLIC_BOATS_TAG);
  revalidatePath("/admin/boats");
  revalidatePath(`/admin/boats/${boatId}`);
  revalidatePath(`/admin/boats/${boatId}/edit`);
  revalidatePath(`/admin/boats/${boatId}/calendar`);
  revalidatePath(`/boats/${boatId}`);
  revalidatePath("/boats/search");
}

function boatIdOf(raw: unknown): string | null {
  const id = (raw as { boatId?: unknown } | null)?.boatId;
  return typeof id === "string" ? id : null;
}

export async function saveBoatRatesAction(raw: unknown): Promise<ActionResponse<null>> {
  try {
    await boatRates.saveBoatRates(raw);
    const boatId = boatIdOf(raw);
    if (boatId) revalidateBoat(boatId);
    return { success: true, data: null, message: "Rates saved." };
  } catch (error) {
    return actionError(error, "Couldn't save the rates.");
  }
}

export async function saveBoatBookingSettingsAction(raw: unknown): Promise<ActionResponse<null>> {
  try {
    await boatRates.saveBoatBookingSettings(raw);
    const boatId = boatIdOf(raw);
    if (boatId) revalidateBoat(boatId);
    return { success: true, data: null, message: "Booking settings saved." };
  } catch (error) {
    return actionError(error, "Couldn't save the booking settings.");
  }
}
