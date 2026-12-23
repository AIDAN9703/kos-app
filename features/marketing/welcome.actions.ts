"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as data from "./welcome.data";

/** Welcome email > Save: on or off, or its offer. A thin wrapper over welcome.data.ts, which checks marketing:send. */
export async function saveWelcomeEmail(
  input: data.SaveWelcomeInput
): Promise<ActionResponse<null>> {
  try {
    await data.saveWelcomeEmail(input);
    revalidatePath("/admin/marketing/welcome");
    return { success: true, data: null };
  } catch (error) {
    return actionError(error, "Couldn't save the welcome email. Try again.");
  }
}
