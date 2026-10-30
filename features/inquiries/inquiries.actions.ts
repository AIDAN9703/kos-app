"use server";

import { revalidatePath } from "next/cache";
import { parsePortal } from "@/features/trips/staff-portal";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as inquiryDoor from "./inquiries.data";

/**
 * A lead's actions: thin wrappers over inquiries.data.ts, which checks
 * access and validates. Each refreshes Trips and the lead's page in both
 * portals. Converting an inquiry is the trip composer's
 * (convertInquiryAction in features/trips/trip.actions.ts).
 */

function revalidateInquiry(inquiryId?: string) {
  revalidatePath("/admin/trips");
  revalidatePath("/brokers");
  if (inquiryId) {
    revalidatePath(`/admin/trips/leads/${inquiryId}`);
    revalidatePath(`/brokers/trips/leads/${inquiryId}`);
  }
}

type Done = ActionResponse<null>;

/**
 * Save lead (the New trip or lead door with no boat yet): where to go next,
 * the lead face. `portal`: the composer's (its route); the href stays in it,
 * and only the viewer's own roles open /admin (portalCan in the door).
 */
export async function saveLeadAction(
  raw: unknown,
  portal?: unknown
): Promise<ActionResponse<{ inquiryId: string; href: string }>> {
  try {
    const result = await inquiryDoor.saveLead(raw, parsePortal(portal));
    revalidateInquiry(result.inquiryId);
    return { success: true, data: result, message: "Lead saved." };
  } catch (error) {
    return actionError(error, "Couldn't save the lead.");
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

/** Email or text the guest from the lead, or log a call. */
export async function replyToLeadAction(raw: unknown): Promise<Done> {
  const how = (raw as { how?: string } | null)?.how;
  try {
    await inquiryDoor.replyToLead(raw);
    revalidateInquiry((raw as { inquiryId?: string } | null)?.inquiryId);
    return {
      success: true,
      data: null,
      message: how === "CALL" ? "Call logged." : how === "SMS" ? "Text sent." : "Email sent.",
    };
  } catch (error) {
    return actionError(error, how === "CALL" ? "Couldn't log the call." : "Couldn't send the reply.");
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
