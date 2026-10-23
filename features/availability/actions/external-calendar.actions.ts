"use server";

import { revalidatePath } from "next/cache";

import * as availability from "@/features/availability/availability.data";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/**
 * A boat's imported (iCal) calendars (admins). Thin wrappers over
 * availability.data.ts.
 */

function revalidateBoatCalendar(boatId: string) {
  revalidatePath(`/admin/boats/${boatId}/calendar`);
  revalidatePath(`/boats/${boatId}`);
}

/** Adds the feed and syncs it once. A first sync that failed comes back as `message`. */
export async function addExternalCalendar(
  boatId: string,
  input: { name: string; icalUrl: string }
): Promise<ActionResponse<{ calendarId: string }>> {
  try {
    const { calendarId, syncError } = await availability.addExternalCalendar(boatId, input);
    revalidateBoatCalendar(boatId);
    return {
      success: true,
      data: { calendarId },
      message: syncError ? `Calendar added, but the first sync failed: ${syncError}` : "Calendar connected.",
    };
  } catch (error) {
    return actionError(error, "Couldn't add the calendar.");
  }
}

export async function syncExternalCalendarNow(
  calendarId: string
): Promise<ActionResponse<{ eventCount: number }>> {
  try {
    const { boatId, eventCount } = await availability.syncExternalCalendarNow(calendarId);
    revalidateBoatCalendar(boatId);
    return {
      success: true,
      data: { eventCount },
      message: `${eventCount} busy time${eventCount === 1 ? "" : "s"} imported.`,
    };
  } catch (error) {
    return actionError(error, "Couldn't sync the calendar.");
  }
}

export async function setExternalCalendarEnabled(
  calendarId: string,
  enabled: boolean
): Promise<ActionResponse<null>> {
  try {
    revalidateBoatCalendar(await availability.setExternalCalendarEnabled(calendarId, enabled));
    return { success: true, data: null, message: enabled ? "Sync resumed." : "Sync paused." };
  } catch (error) {
    return actionError(error, "Couldn't update the calendar.");
  }
}

export async function removeExternalCalendar(calendarId: string): Promise<ActionResponse<null>> {
  try {
    revalidateBoatCalendar(await availability.removeExternalCalendar(calendarId));
    return { success: true, data: null, message: "Calendar removed." };
  } catch (error) {
    return actionError(error, "Couldn't remove the calendar.");
  }
}
