import { logEvent } from "@/features/history/log";
import { assertInquiryMove } from "@/features/inquiries/domain/inquiry-status";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { InquiryCloseReason } from "@/shared/domain/values";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import type { UseCase } from "@/shared/lib/use-case";
import * as inquiryWrites from "../queries/inquiries.writes";

/** Closes the inquiry with a reason (rule 5.1; inquiry:edit). A converted one can't close. */
export const closeInquiry: UseCase<
  { inquiryId: string; reason: InquiryCloseReason; note?: string | null },
  void
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { inquiry: ["edit"] });
  const inquiry = await inquiryWrites.lockInquiry(ctx.tx, input.inquiryId);
  assertInquiryMove(inquiry.status, "CLOSED");
  const note = input.note?.trim() || null;
  await inquiryWrites.updateInquiry(ctx.tx, inquiry.id, {
    status: "CLOSED",
    closedAt: ctx.now,
    closedByUserId: actorFields(ctx.actor).actorUserId,
    closeReason: input.reason,
    closeNote: note,
    updatedAt: ctx.now,
  });
  await logEvent(ctx, {
    inquiryId: inquiry.id,
    type: EVENT_TYPES.INQUIRY_CLOSED,
    summary: `Inquiry closed: ${input.reason.toLowerCase().replaceAll("_", " ")}`,
    content: note,
    before: { status: inquiry.status },
    after: { status: "CLOSED", closeReason: input.reason },
  });
};
