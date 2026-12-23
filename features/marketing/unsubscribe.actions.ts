"use server";

import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import { UNSUBSCRIBE_FAILED } from "./domain/email-words";
import { unsubscribeByLink } from "./unsubscribe.data";

/** The unsubscribe page's button. `data` false: the link isn't one of KOS's. */
export async function unsubscribeAction(token: string): Promise<ActionResponse<boolean>> {
  try {
    return { success: true, data: await unsubscribeByLink(String(token)) };
  } catch (error) {
    return actionError(error, UNSUBSCRIBE_FAILED);
  }
}
