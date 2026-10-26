"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as inquiryDoor from "./inquiries.data";

/**
 * The inbox's actions: thin wrappers over inquiries.data.ts, which checks
 * access and validates. Each refreshes the inbox and the inquiry's page in
 * both portals. Converting an inquiry is the trip composer's
 * (convertInquiryAction in features/trips/trip.actions.ts).
 */

function revalidateInquiry(inquiryId?: string) {
  revalidatePath("/admin/trips/leads");
  revalidatePath("/brokers/inquiries");
  if (inquiryId) {
    revalidatePath(`/admin/trips/leads/${inquiryId}`);
    revalidatePath(`/brokers/inquiries/${inquiryId}`);
  }
}

type Done = ActionResponse<null>;

export async function logInquiryAction(
  raw: unknown
): Promise<ActionResponse<{ inquiryId: string; customerId: string }>> {
  try {
    const result = await inquiryDoor.logInquiry(raw);
    revalidateInquiry(result.inquiryId);
    return { success: true, data: result, message: "Lead logged." };
  } catch (error) {
    return actionError(error, "Couldn't log the lead.");
  }
}

export async function claimInquiryAction(inquiryId: string): Promise<Done> {
  try {
    await inquiryDoor.claimInquiry(inquiryId);
    revalidateInquiry(inquiryId);
    return { success: true, data: null, message: "The lead is yours." };
  } catch (error) {
    return actionError(error, "Couldn't claim the lead.");
  }
}

/** Null unassigns. */
export async function assignInquiryAction(inquiryId: string, staffUserId: string | null): Promise<Done> {
  try {
    await inquiryDoor.assignInquiry(inquiryId, staffUserId);
    revalidateInquiry(inquiryId);
    return { success: true, data: null, message: staffUserId ? "Lead assigned." : "Lead unassigned." };
  } catch (error) {
    return actionError(error, "Couldn't assign the lead.");
  }
}

export async function recordInquiryReplyAction(raw: unknown): Promise<Done> {
  try {
    await inquiryDoor.recordInquiryReply(raw);
    revalidateInquiry((raw as { inquiryId?: string } | null)?.inquiryId);
    return { success: true, data: null, message: "Reply logged." };
  } catch (error) {
    return actionError(error, "Couldn't log the reply.");
  }
}

export async function addInquiryNoteAction(raw: unknown): Promise<Done> {
  try {
    await inquiryDoor.addInquiryNote(raw);
    revalidateInquiry((raw as { inquiryId?: string } | null)?.inquiryId);
    return { success: true, data: null, message: "Note added." };
  } catch (error) {
    return actionError(error, "Couldn't add the note.");
  }
}

export async function closeInquiryAction(raw: unknown): Promise<Done> {
  try {
    await inquiryDoor.closeInquiry(raw);
    revalidateInquiry((raw as { inquiryId?: string } | null)?.inquiryId);
    return { success: true, data: null, message: "Lead closed." };
  } catch (error) {
    return actionError(error, "Couldn't close the lead.");
  }
}

export async function reopenInquiryAction(inquiryId: string): Promise<Done> {
  try {
    await inquiryDoor.reopenInquiry(inquiryId);
    revalidateInquiry(inquiryId);
    return { success: true, data: null, message: "Lead reopened." };
  } catch (error) {
    return actionError(error, "Couldn't reopen the lead.");
  }
}
