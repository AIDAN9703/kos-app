import { logEvent } from "@/features/history/log";
import { checkAssignee } from "@/features/pipeline/use-cases/assignee";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import type { UseCase } from "@/shared/lib/use-case";
import * as inquiryWrites from "../queries/inquiries.writes";

/**
 * Gives the inquiry to an admin or the guest's own broker (checkAssignee), or
 * unassigns it with null (rule 5.2; inquiry:assign).
 */
export const assignInquiry: UseCase<
  { inquiryId: string; staffUserId: string | null },
  void
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { inquiry: ["assign"] });
  const inquiry = await inquiryWrites.lockInquiry(ctx.tx, input.inquiryId);
  if (inquiry.staffUserId === input.staffUserId) return;

  const member = await checkAssignee(ctx, {
    customerId: inquiry.customerId,
    from: inquiry.staffUserId,
    to: input.staffUserId,
  });
  await inquiryWrites.updateInquiry(ctx.tx, inquiry.id, {
    staffUserId: input.staffUserId,
    updatedAt: ctx.now,
  });
  await logEvent(ctx, {
    inquiryId: inquiry.id,
    type: EVENT_TYPES.INQUIRY_ASSIGNED,
    summary: member ? `Inquiry assigned to ${member.name}` : "Inquiry unassigned",
    before: { staffUserId: inquiry.staffUserId, staffName: inquiry.staffName },
    after: { staffUserId: input.staffUserId, staffName: member?.name ?? null },
  });
};
