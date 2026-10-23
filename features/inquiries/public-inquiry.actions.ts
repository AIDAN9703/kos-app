"use server";

import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as inquiry from "./public-inquiry.data";

/**
 * The website's question forms, from the browser. Thin wrappers over
 * public-inquiry.data.ts, which validates, throttles and records them.
 */

const RECEIVED = "Thanks. We'll reply within 24 hours.";
const FALLBACK = "We couldn't send that. Please try again, or call us.";

export async function submitGeneralInquiryAction(raw: unknown): Promise<ActionResponse<null>> {
  try {
    await inquiry.submitGeneralInquiry(raw);
    return { success: true, data: null, message: RECEIVED };
  } catch (error) {
    return actionError(error, FALLBACK);
  }
}

export async function submitContactFormAction(raw: unknown): Promise<ActionResponse<null>> {
  try {
    await inquiry.submitContactForm(raw);
    return { success: true, data: null, message: RECEIVED };
  } catch (error) {
    return actionError(error, FALLBACK);
  }
}

export async function submitTermCharterInquiryAction(raw: unknown): Promise<ActionResponse<null>> {
  try {
    await inquiry.submitTermCharterInquiry(raw);
    return {
      success: true,
      data: null,
      message: "Thanks. Our term charter team will reply within 24 hours.",
    };
  } catch (error) {
    return actionError(error, FALLBACK);
  }
}

export async function submitBoatQuestionAction(raw: unknown): Promise<ActionResponse<null>> {
  try {
    await inquiry.submitBoatQuestion(raw);
    return { success: true, data: null, message: RECEIVED };
  } catch (error) {
    return actionError(error, FALLBACK);
  }
}
