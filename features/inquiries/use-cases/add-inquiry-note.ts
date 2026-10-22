import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import * as inquiryWrites from "../queries/inquiries.writes";

/** A staff note on the inquiry's timeline (inquiry:edit). */
export const addInquiryNote: UseCase<{ inquiryId: string; content: string }, void> = async (
  ctx,
  input
) => {
  requireActorCan(ctx.actor, { inquiry: ["edit"] });
  const content = input.content.trim();
  if (!content) throw new InvalidFields({ content: ["Write the note first."] });
  const inquiry = await inquiryWrites.lockInquiry(ctx.tx, input.inquiryId);
  await logEvent(ctx, {
    inquiryId: inquiry.id,
    type: EVENT_TYPES.NOTE_ADDED,
    summary: "Note added",
    content,
  });
};
