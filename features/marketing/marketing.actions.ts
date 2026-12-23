"use server";

import { revalidatePath } from "next/cache";
import * as data from "@/features/marketing/marketing.data";
import type { UnsubscribeCheckResult } from "@/features/marketing/domain/resend-check";
import { people } from "@/features/marketing/components/screen-words";
import type {
  AddPersonInput,
  CampaignDraftInput,
  ImportBatchInput,
  ImportCheckInput,
} from "@/features/marketing/marketing.validation";
import type {
  AddPersonOutcome,
  ImportOutcome,
  ImportPreview,
  SyncNowResult,
} from "@/features/marketing/marketing.types";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/** Marketing actions. Thin wrappers over marketing.data.ts, which checks marketing:send. */

/** Campaigns (its numbers and editors) and the Mailing list show the list. */
function revalidateMarketing() {
  revalidatePath("/admin/marketing/campaigns", "layout");
  revalidatePath("/admin/marketing/mailing-list");
}

/** Before a file is saved: how many of these addresses nothing would happen to. */
export async function previewImport(
  input: ImportCheckInput
): Promise<ActionResponse<ImportPreview>> {
  try {
    return { success: true, data: await data.previewImport(input) };
  } catch (error) {
    return actionError(error, "Couldn't check who's already in KOS.");
  }
}

/**
 * One batch of a file: the sheet sends them one after another. It doesn't
 * refresh the pages, which would redraw the list 20 times for one file: the
 * sheet does it once, at the end.
 */
export async function importContacts(
  input: ImportBatchInput
): Promise<ActionResponse<ImportOutcome>> {
  try {
    return { success: true, data: await data.importContacts(input) };
  } catch (error) {
    return actionError(error, "Something went wrong.");
  }
}

/** Add people > One person. */
export async function addPersonToList(
  input: AddPersonInput
): Promise<ActionResponse<AddPersonOutcome>> {
  try {
    const result = await data.addPersonToList(input);
    if (result.result === "ADDED") revalidateMarketing();
    return { success: true, data: result };
  } catch (error) {
    return actionError(error, "Couldn't add them. Try again.");
  }
}

/** One slice of "Sync to Resend"; `skipIds` are the contacts Resend refused earlier in the round. */
export async function syncContacts(skipIds: string[] = []): Promise<ActionResponse<SyncNowResult>> {
  try {
    const result = await data.syncContactsNow({ skipIds });
    revalidateMarketing();
    return { success: true, data: result };
  } catch (error) {
    return actionError(error, "Sync failed");
  }
}

/**
 * One call of "Check with Resend" (unsubscribes KOS missed). Pass back `next`
 * until it is null; finished when `next` and `error` are both null.
 */
export async function checkUnsubscribesWithResend(
  after: string | null = null
): Promise<ActionResponse<UnsubscribeCheckResult>> {
  try {
    const result = await data.checkUnsubscribesWithResend({ after });
    revalidateMarketing();
    return { success: true, data: result };
  } catch (error) {
    return actionError(error, "Couldn't check unsubscribes");
  }
}

export async function unsubscribeContact(customerId: string): Promise<ActionResponse<null>> {
  try {
    await data.unsubscribeContact(customerId);
    revalidateMarketing();
    return { success: true, data: null, message: "Unsubscribed" };
  } catch (error) {
    return actionError(error, "Couldn't unsubscribe them");
  }
}

export async function updateMailingAddress(address: string): Promise<ActionResponse<null>> {
  try {
    await data.updateMailingAddress(address);
    revalidateMarketing();
    return { success: true, data: null, message: "Address saved" };
  } catch (error) {
    return actionError(error, "Couldn't save the address");
  }
}

export async function createCampaign(): Promise<ActionResponse<{ id: string }>> {
  try {
    const id = await data.createCampaign();
    revalidateMarketing();
    return { success: true, data: { id } };
  } catch (error) {
    return actionError(error, "Couldn't start a campaign");
  }
}

/** Copies any campaign into a new draft named "<name> (copy)"; returns the copy's id. */
export async function duplicateCampaign(id: string): Promise<ActionResponse<{ id: string }>> {
  try {
    const copyId = await data.duplicateCampaign(id);
    revalidateMarketing();
    return { success: true, data: { id: copyId }, message: "Copied as a new draft" };
  } catch (error) {
    return actionError(error, "Couldn't copy the campaign");
  }
}

export async function saveCampaignDraft(
  id: string,
  input: CampaignDraftInput
): Promise<ActionResponse<null>> {
  try {
    await data.saveCampaignDraft(id, input);
    revalidateMarketing();
    return { success: true, data: null };
  } catch (error) {
    return actionError(error, "Couldn't save the draft");
  }
}

export async function deleteCampaignDraft(id: string): Promise<ActionResponse<null>> {
  try {
    await data.deleteCampaignDraft(id);
    revalidateMarketing();
    return { success: true, data: null, message: "Draft deleted" };
  } catch (error) {
    return actionError(error, "Couldn't delete the draft");
  }
}

export async function sendCampaignTest(id: string, to: string): Promise<ActionResponse<null>> {
  try {
    await data.sendCampaignTest(id, to);
    return { success: true, data: null, message: `Test sent to ${to}` };
  } catch (error) {
    return actionError(error, "Couldn't send the test");
  }
}

export async function sendCampaign(
  id: string,
  scheduledAt: string | null
): Promise<ActionResponse<null>> {
  try {
    const result = await data.sendCampaign(id, scheduledAt);
    revalidateMarketing();
    return {
      success: true,
      data: null,
      message: result.scheduled
        ? `Scheduled for ${people(result.recipients)}`
        : `Sent to ${people(result.recipients)}`,
    };
  } catch (error) {
    return actionError(error, "Couldn't send the campaign");
  }
}

export async function cancelScheduledCampaign(id: string): Promise<ActionResponse<null>> {
  try {
    await data.cancelScheduledCampaign(id);
    revalidateMarketing();
    return { success: true, data: null, message: "Schedule cancelled. It's a draft again." };
  } catch (error) {
    return actionError(error, "Couldn't cancel it");
  }
}
