"use server";

import { unstable_rethrow } from "next/navigation";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as answerDoor from "./owner-answer.data";
import type { AnswerOutcome } from "./use-cases/answer-owner";

/** The answer link's actions (/o/[token]): thin wrappers over owner-answer.data.ts. */

export async function answerByLinkAction(
  token: string,
  raw: unknown
): Promise<ActionResponse<AnswerOutcome>> {
  try {
    return { success: true, data: await answerDoor.answerByLink(token, raw) };
  } catch (error) {
    unstable_rethrow(error);
    return actionError(error, "Couldn't save your answer. Please call us.");
  }
}

export async function agreeToTextsByLinkAction(
  token: string
): Promise<ActionResponse<{ changed: boolean }>> {
  try {
    return {
      success: true,
      data: await answerDoor.agreeToTextsByLink(token),
      message: "We'll text you future requests.",
    };
  } catch (error) {
    unstable_rethrow(error);
    return actionError(error, "Couldn't save that.");
  }
}
