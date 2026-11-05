import { logEvent } from "@/features/history/log";
import { checkAssignee } from "@/features/pipeline/use-cases/assignee";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import * as inquiryWrites from "../queries/inquiries.writes";

/**
 * The staff member takes an unassigned inquiry (rule 5.2; inquiry:claim), as
 * an assignee checkAssignee allows. Claiming one that is already theirs
 * changes nothing. Two people claiming at once: the second gets a
 * ConflictError.
 */
export const claimInquiry: UseCase<{ inquiryId: string }, void> = async (ctx, input) => {
  requireActorCan(ctx.actor, { inquiry: ["claim"] });
  if (ctx.actor.kind !== "STAFF") throw new AccessDenied("Only staff can claim a lead.", 403);
  const userId = ctx.actor.userId;

  const inquiry = await inquiryWrites.lockInquiry(ctx.tx, input.inquiryId);
  if (inquiry.staffUserId === userId) return;
  if (inquiry.staffUserId === null) {
    await checkAssignee(ctx, { customerId: inquiry.customerId, from: null, to: userId });
  }
  if (
    inquiry.staffUserId !== null ||
    !(await inquiryWrites.claimInquiryRow(ctx.tx, inquiry.id, userId))
  ) {
    throw new ConflictError(
      `${inquiry.staffName ?? "Someone else"} already has this inquiry. An admin can reassign it.`
    );
  }
  await logEvent(ctx, {
    inquiryId: inquiry.id,
    type: EVENT_TYPES.INQUIRY_CLAIMED,
    summary: "Inquiry claimed",
    before: { staffUserId: null },
    after: { staffUserId: userId },
  });
};
