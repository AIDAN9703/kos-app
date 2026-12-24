"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import type { SocialPostInput } from "./marketing.validation";
import * as data from "./social-posts.data";

/** Social post actions. Thin wrappers over social-posts.data.ts, which checks marketing:send. */

/** A post is on the calendar and on its campaign's page. */
function revalidatePosts() {
  revalidatePath("/admin/marketing", "layout");
}

export async function createSocialPost(
  input: SocialPostInput
): Promise<ActionResponse<{ id: string }>> {
  try {
    const id = await data.createSocialPost(input);
    revalidatePosts();
    return { success: true, data: { id } };
  } catch (error) {
    return actionError(error, "Couldn't create the post. Try again.");
  }
}

export async function saveSocialPost(
  id: string,
  input: SocialPostInput
): Promise<ActionResponse<null>> {
  try {
    await data.saveSocialPost(id, input);
    revalidatePosts();
    return { success: true };
  } catch (error) {
    return actionError(error, "Couldn't save the post. Try again.");
  }
}

export async function moveSocialPost(input: {
  postId: string;
  day: string;
}): Promise<ActionResponse<null>> {
  try {
    await data.moveSocialPost(input);
    revalidatePosts();
    return { success: true };
  } catch (error) {
    return actionError(error, "Couldn't move the post. Try again.");
  }
}

export async function markSocialPost(input: {
  postId: string;
  published: boolean;
}): Promise<ActionResponse<null>> {
  try {
    await data.markSocialPost(input);
    revalidatePosts();
    return { success: true };
  } catch (error) {
    return actionError(error, "Couldn't update the post. Try again.");
  }
}

export async function deleteSocialPost(id: string): Promise<ActionResponse<null>> {
  try {
    await data.deleteSocialPost(id);
    revalidatePosts();
    return { success: true };
  } catch (error) {
    return actionError(error, "Couldn't delete the post. Try again.");
  }
}
