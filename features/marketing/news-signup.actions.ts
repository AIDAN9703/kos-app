"use server";

import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import { NEWS_HIDDEN_FIELD, ON_THE_LIST } from "./domain/email-words";
import * as news from "./news-signup.data";

/**
 * The news page's form, from the browser (useActionState): a thin wrapper
 * over news-signup.data.ts, which validates, throttles and records. The
 * answer is the same for every address.
 */
export async function joinNewsAction(
  _previous: ActionResponse<null> | null,
  form: FormData
): Promise<ActionResponse<null>> {
  try {
    await news.joinNews({
      email: form.get("email") ?? undefined,
      [NEWS_HIDDEN_FIELD]: form.get(NEWS_HIDDEN_FIELD) ?? undefined,
    });
    return { success: true, data: null, message: ON_THE_LIST };
  } catch (error) {
    return actionError(error, "We couldn't add you just now. Please try again.");
  }
}
