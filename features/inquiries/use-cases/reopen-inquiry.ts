import { logEvent } from "@/features/history/log";
import { assertInquiryMove } from "@/features/inquiries/domain/inquiry-status";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import type { UseCase } from "@/shared/lib/use-case";
import * as inquiryWrites from "../queries/inquiries.writes";

/** CLOSED back to NEW (inquiry:edit). The close reason and note are cleared; the timeline keeps them. */
export const reopenInquiry: UseCase<{ inquiryId: string }, void> = async (ctx, input) => {
  requireActorCan(ctx.actor, { inquiry: ["edit"] });
  const inquiry = await inquiryWrites.lockInquiry(ctx.tx, input.inquiryId);
  assertInquiryMove(inquiry.status, "NEW");
  await inquiryWrites.updateInquiry(ctx.tx, inquiry.id, {
    status: "NEW",
    closedAt: null,
    closedByUserId: null,
    closeReason: null,
    closeNote: null,
    updatedAt: ctx.now,
  });
  await logEvent(ctx, {
    inquiryId: inquiry.id,
    type: EVENT_TYPES.INQUIRY_REOPENED,
    summary: "Inquiry reopened",
    before: { status: inquiry.status, closeReason: inquiry.closeReason },
    after: { status: "NEW" },
  });
};
