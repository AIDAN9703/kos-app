"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as data from "./social-shares.data";
import type { BufferAccount, SchedulePostInput, SocialShare } from "./social-shares.types";

/** Buffer actions. Thin wrappers over social-shares.data.ts, which checks marketing:send. */

export async function loadBufferAccounts(): Promise<ActionResponse<BufferAccount[]>> {
  try {
    return { success: true, data: await data.getBufferAccounts() };
  } catch (error) {
    return actionError(error, "Couldn't load the accounts from Buffer. Try again.");
  }
}

export async function schedulePost(
  input: SchedulePostInput
): Promise<ActionResponse<SocialShare[]>> {
  try {
    const shares = await data.schedulePost(input);
    revalidatePath("/admin/marketing", "layout");
    return { success: true, data: shares };
  } catch (error) {
    return actionError(error, "Couldn't schedule the post. Check its status, then try again.");
  }
}

export async function checkPost(postId: string): Promise<ActionResponse<SocialShare[]>> {
  try {
    const shares = await data.checkPost(postId);
    revalidatePath("/admin/marketing", "layout");
    return { success: true, data: shares };
  } catch (error) {
    return actionError(error, "Couldn't check the post in Buffer. Try again.");
  }
}
