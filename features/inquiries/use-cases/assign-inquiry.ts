import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { findStaffMember } from "../queries/inquiries.reads";
import * as inquiryWrites from "../queries/inquiries.writes";

/** Gives the inquiry to a staff member, or unassigns it with null (rule 5.2; inquiry:assign). */
export const assignInquiry: UseCase<
  { inquiryId: string; staffUserId: string | null },
  void
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { inquiry: ["assign"] });
  const inquiry = await inquiryWrites.lockInquiry(ctx.tx, input.inquiryId);
  if (inquiry.staffUserId === input.staffUserId) return;

  const member = input.staffUserId ? await findStaffMember(ctx.tx, input.staffUserId) : null;
  if (input.staffUserId && !member) {
    throw new InvalidFields({ staffUserId: ["Pick an admin or a broker."] });
  }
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
