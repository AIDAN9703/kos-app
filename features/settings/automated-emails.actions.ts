"use server";

import * as emails from "@/features/settings/automated-emails.data";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/** Settings > Automated emails: "Send test email", one email with sample details to one address. */
export async function sendAutomatedEmailTestAction(input: {
  slug: string;
  to: string;
}): Promise<ActionResponse<null>> {
  try {
    await emails.sendAutomatedEmailTest(input);
    return { success: true, data: null, message: "Test email sent" };
  } catch (error) {
    return actionError(error, "Couldn't send the test email.");
  }
}
