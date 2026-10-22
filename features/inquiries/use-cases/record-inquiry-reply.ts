import { logEvent } from "@/features/history/log";
import { assertInquiryMove } from "@/features/inquiries/domain/inquiry-status";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { ContactMethod } from "@/shared/domain/values";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import * as inquiryWrites from "../queries/inquiries.writes";

const METHOD_LABELS: Record<ContactMethod, string> = {
  EMAIL: "email",
  PHONE: "phone",
  SMS: "text",
  IN_PERSON: "in person",
  OTHER: "another way",
};

/**
 * Logs a reply to the guest (inquiry:edit). The first one stamps
 * first_replied_at, which stops the reply alert (rule 5.3), and a NEW inquiry
 * becomes REPLIED. On a closed or converted inquiry it's logged and nothing
 * else changes.
 */
export const recordInquiryReply: UseCase<
  { inquiryId: string; method: ContactMethod; summary: string },
  void
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { inquiry: ["edit"] });
  const summary = input.summary.trim();
  if (!summary) throw new InvalidFields({ summary: ["Say what you told them."] });

  const inquiry = await inquiryWrites.lockInquiry(ctx.tx, input.inquiryId);
  const patch: { status?: "REPLIED"; firstRepliedAt?: Date } = {};
  if (inquiry.firstRepliedAt === null) patch.firstRepliedAt = ctx.now;
  if (inquiry.status === "NEW") {
    assertInquiryMove("NEW", "REPLIED");
    patch.status = "REPLIED";
  }
  if (Object.keys(patch).length > 0) {
    await inquiryWrites.updateInquiry(ctx.tx, inquiry.id, { ...patch, updatedAt: ctx.now });
  }
  await logEvent(ctx, {
    inquiryId: inquiry.id,
    type: EVENT_TYPES.INQUIRY_REPLIED,
    summary: `Replied by ${METHOD_LABELS[input.method]}`,
    content: summary,
    contactMethod: input.method,
    ...(patch.status
      ? { before: { status: inquiry.status }, after: { status: patch.status } }
      : {}),
  });
};
