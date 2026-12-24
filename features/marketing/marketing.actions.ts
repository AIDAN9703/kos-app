"use server";

import { revalidatePath } from "next/cache";
import * as data from "@/features/marketing/marketing.data";
import { SEND_UNKNOWN } from "@/features/marketing/domain/campaign-words";
import type { UnsubscribeCheckResult } from "@/features/marketing/domain/resend-check";
import type {
  AddPersonInput,
  CampaignDraftInput,
  CreateCampaignInput,
  ImportBatchInput,
  ImportCheckInput,
  PlanCampaignInput,
  ReviewedCampaignInput,
  UnsubscribeContactInput,
} from "@/features/marketing/marketing.validation";
import type {
  AddPersonOutcome,
  ImportOutcome,
  ImportPreview,
  SyncNowResult,
} from "@/features/marketing/marketing.types";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import { plural } from "@/shared/lib/utils/plural";

/** Marketing actions. Thin wrappers over marketing.data.ts, which checks marketing:send. */

/** Every marketing page shows the list or the campaigns: the calendar, an offer. */
function revalidateMarketing() {
  revalidatePath("/admin/marketing", "layout");
}

/** Before a file is saved: how many of these addresses nothing would happen to. */
export async function previewImport(
  input: ImportCheckInput
): Promise<ActionResponse<ImportPreview>> {
  try {
    return { success: true, data: await data.previewImport(input) };
  } catch (error) {
    return actionError(error, "Couldn't check the file against existing contacts. Try again.");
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

/** Add contacts > Single contact. */
export async function addPersonToList(
  input: AddPersonInput
): Promise<ActionResponse<AddPersonOutcome>> {
  try {
    const result = await data.addPersonToList(input);
    if (result.result === "ADDED") revalidateMarketing();
    return { success: true, data: result };
  } catch (error) {
    return actionError(error, "Couldn't add the contact. Try again.");
  }
}

/** One slice of "Sync contacts"; `skipIds` are the contacts Resend refused earlier in the round. */
export async function syncContacts(skipIds: string[] = []): Promise<ActionResponse<SyncNowResult>> {
  try {
    const result = await data.syncContactsNow({ skipIds });
    revalidateMarketing();
    return { success: true, data: result };
  } catch (error) {
    return actionError(error, "Couldn't sync contacts. Try again.");
  }
}

/**
 * One call of "Sync unsubscribes" (the ones KOS missed). Pass back `next`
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
    return actionError(error, "Couldn't sync unsubscribes. Try again.");
  }
}

export async function unsubscribeContact(
  input: UnsubscribeContactInput
): Promise<ActionResponse<null>> {
  try {
    await data.unsubscribeContact(input);
    revalidateMarketing();
    return { success: true, data: null, message: "Unsubscribed" };
  } catch (error) {
    return actionError(error, "Couldn't unsubscribe the contact. Try again.");
  }
}

export async function updateMailingAddress(address: string): Promise<ActionResponse<null>> {
  try {
    await data.updateMailingAddress(address);
    revalidateMarketing();
    return { success: true, data: null, message: "Mailing address saved" };
  } catch (error) {
    return actionError(error, "Couldn't save the mailing address. Try again.");
  }
}

/** Starts a draft: { starter, offerId?, plannedFor? }. Returns its id. */
export async function createCampaign(
  input: CreateCampaignInput
): Promise<ActionResponse<{ id: string }>> {
  try {
    const id = await data.createCampaign(input);
    revalidateMarketing();
    return { success: true, data: { id } };
  } catch (error) {
    return actionError(error, "Couldn't create the campaign. Try again.");
  }
}

/** The day a draft is planned for on the calendar, or none (`day: null`). */
export async function planCampaign(input: PlanCampaignInput): Promise<ActionResponse<null>> {
  try {
    await data.planCampaign(input);
    revalidateMarketing();
    return { success: true, data: null, message: input.day ? "Date saved" : "Date removed" };
  } catch (error) {
    return actionError(error, "Couldn't save the date. Try again.");
  }
}

/** Asks Resend again for a sent campaign's results; `changed` says there's something new to show. */
export async function refreshCampaignResults(
  campaignId: string
): Promise<ActionResponse<{ changed: boolean }>> {
  try {
    const result = await data.refreshCampaignResults(campaignId);
    if (result.changed) revalidateMarketing();
    return { success: true, data: result };
  } catch (error) {
    return actionError(error, "Couldn't get the latest results. Try again.");
  }
}

/** Copies any campaign into a new draft named "<name> (copy)"; returns the copy's id. */
export async function duplicateCampaign(id: string): Promise<ActionResponse<{ id: string }>> {
  try {
    const copyId = await data.duplicateCampaign(id);
    revalidateMarketing();
    return { success: true, data: { id: copyId }, message: "Campaign duplicated" };
  } catch (error) {
    return actionError(error, "Couldn't duplicate the campaign. Try again.");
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
    return actionError(error, "Couldn't save the draft. Try again.");
  }
}

export async function deleteCampaignDraft(id: string): Promise<ActionResponse<null>> {
  try {
    await data.deleteCampaignDraft(id);
    revalidateMarketing();
    return { success: true, data: null, message: "Draft deleted" };
  } catch (error) {
    return actionError(error, "Couldn't delete the draft. Try again.");
  }
}

export async function sendCampaignTest(id: string, to: string): Promise<ActionResponse<null>> {
  try {
    await data.sendCampaignTest(id, to);
    return { success: true, data: null, message: `Test email sent to ${to}` };
  } catch (error) {
    return actionError(error, "Couldn't send the test email. Try again.");
  }
}

export async function sendCampaign(
  id: string,
  scheduledAt: string | null,
  reviewed: ReviewedCampaignInput
): Promise<ActionResponse<null>> {
  try {
    const result = await data.sendCampaign(id, scheduledAt, reviewed);
    revalidateMarketing();
    return {
      success: true,
      data: null,
      message: result.scheduled
        ? `Scheduled for ${plural(result.recipients, "recipient")}`
        : `Sent to ${plural(result.recipients, "recipient")}`,
    };
  } catch (error) {
    // It may have gone out all the same (Resend didn't answer): the page then shows it as sent.
    revalidateMarketing();
    return actionError(error, SEND_UNKNOWN);
  }
}

export async function sendCampaignTextTest(id: string): Promise<ActionResponse<null>> {
  try {
    await data.sendCampaignTextTest(id);
    return { success: true, data: null, message: "Test SMS sent to your mobile number" };
  } catch (error) {
    return actionError(error, "Couldn't send the test SMS. Try again.");
  }
}

export async function cancelCampaignTexts(id: string): Promise<ActionResponse<null>> {
  try {
    await data.cancelCampaignTexts(id);
    revalidateMarketing();
    return { success: true, data: null, message: "SMS cancelled" };
  } catch (error) {
    return actionError(error, "Couldn't cancel the SMS. Try again.");
  }
}

export async function cancelScheduledCampaign(id: string): Promise<ActionResponse<null>> {
  try {
    await data.cancelScheduledCampaign(id);
    revalidateMarketing();
    return {
      success: true,
      data: null,
      message: "Schedule cancelled. The campaign is a draft again.",
    };
  } catch (error) {
    return actionError(error, "Couldn't cancel the schedule. Try again.");
  }
}
