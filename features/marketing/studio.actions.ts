"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as data from "./studio.data";
import type { FleetPhotos } from "./studio.types";
import type { BrandVoiceInput } from "./studio.validation";

/**
 * Idea Studio's quick writes: thin wrappers over studio.data.ts, which checks marketing:send.
 * Asking for ideas goes through app/api/admin/marketing/ideas instead, since a browser runs its
 * actions one at a time and that one can take a minute.
 */

const IDEAS_PATH = "/admin/marketing/ideas";

/** Its posts and drafts show on the calendar, on campaigns and on the page itself. */
function revalidateMarketing() {
  revalidatePath("/admin/marketing", "layout");
}

export async function saveIdea(ideaId: string, saved: boolean): Promise<ActionResponse<null>> {
  try {
    await data.saveIdea({ ideaId, saved });
    revalidatePath(IDEAS_PATH);
    return { success: true, data: null };
  } catch (error) {
    return actionError(error, "Couldn't save the idea. Try again.");
  }
}

export async function deleteIdea(ideaId: string): Promise<ActionResponse<null>> {
  try {
    await data.deleteIdea(ideaId);
    revalidatePath(IDEAS_PATH);
    return { success: true, data: null, message: "Idea deleted" };
  } catch (error) {
    return actionError(error, "Couldn't delete the idea. Try again.");
  }
}

export async function planIdeas(
  ideaIds: string[]
): Promise<ActionResponse<{ posts: { id: string; month: string }[] }>> {
  try {
    const planned = await data.planIdeas({ ideaIds });
    revalidateMarketing();
    return { success: true, data: planned };
  } catch (error) {
    return actionError(error, "Couldn't add to the calendar. Try again.");
  }
}

export async function undoPlan(postIds: string[]): Promise<ActionResponse<null>> {
  try {
    await data.undoPlan({ postIds });
    revalidateMarketing();
    return { success: true, data: null };
  } catch (error) {
    return actionError(error, "Couldn't remove the posts. Try again.");
  }
}

export async function createCampaignFromIdea(
  ideaId: string
): Promise<ActionResponse<{ campaignId: string }>> {
  try {
    const campaignId = await data.createCampaignFromIdea(ideaId);
    revalidateMarketing();
    return { success: true, data: { campaignId } };
  } catch (error) {
    return actionError(error, "Couldn't create the campaign. Try again.");
  }
}

export async function saveBrandVoice(voice: BrandVoiceInput): Promise<ActionResponse<null>> {
  try {
    await data.saveBrandVoice(voice);
    revalidatePath(IDEAS_PATH);
    return { success: true, data: null, message: "Brand voice saved" };
  } catch (error) {
    return actionError(error, "Couldn't save the brand voice. Try again.");
  }
}

/** Fleet photos, once its dialog opens. */
export async function loadFleetPhotos(): Promise<ActionResponse<FleetPhotos[]>> {
  try {
    return { success: true, data: await data.getFleetPhotos() };
  } catch (error) {
    return actionError(error, "Couldn't load the photos. Try again.");
  }
}
