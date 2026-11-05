import { logEvent } from "@/features/history/log";
import { assertInquiryMove } from "@/features/inquiries/domain/inquiry-status";
import {
  assertReachable,
  queueReply,
  replyText,
  type ReplyChannel,
} from "@/features/pipeline/use-cases/queue-reply";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { ContactMethod } from "@/shared/domain/values";
import { hasReplyWithKey } from "@/features/history/queries/events.reads";
import { checkAssignee } from "@/features/pipeline/use-cases/assignee";
import { actorCan, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, StageError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import * as inquiryWrites from "../queries/inquiries.writes";

/** How staff answered: sent from the app (email or text), or a call they log. */
export type LeadReplyHow = ReplyChannel | "CALL";

const HOW: Record<LeadReplyHow, { method: ContactMethod; words: string }> = {
  EMAIL: { method: "EMAIL", words: "email" },
  SMS: { method: "SMS", words: "text" },
  CALL: { method: "PHONE", words: "phone" },
};

/**
 * Staff answer a lead (PORTALS 6.1 b, 10.1 row 4; rule 5.3): by email or by
 * text from the app (a text only with SMS consent), or a call they log.
 * - A broker answers only their own; an unassigned lead an admin answers
 *   becomes theirs (inquiry:claim).
 * - The first answer stamps first_replied_at, which stops the reply-due
 *   alert, and a New lead becomes Replied.
 * - It's on the timeline with their words; an email or text goes after
 *   commit through the messaging module, keyed on this event.
 * A closed lead can still be answered; it stays closed. A converted one is
 * its trip's now.
 */
export const replyToLead: UseCase<
  {
    inquiryId: string;
    how: LeadReplyHow;
    text: string;
    /** The reply box's one-time key: a repeat with it changes and sends nothing. */
    replyKey?: string;
  },
  void
> = async (
  ctx,
  input
) => {
  requireActorCan(ctx.actor, { inquiry: ["edit"] });
  if (ctx.actor.kind !== "STAFF") throw new AccessDenied("Only staff can answer a lead.", 403);
  const userId = ctx.actor.userId;
  const text = replyText(input.text, input.how);

  const inquiry = await inquiryWrites.lockInquiry(ctx.tx, input.inquiryId);
  // Checked again under the lock: it may have changed hands since the door looked.
  if (inquiry.staffUserId !== userId && !actorCan(ctx.actor, { inquiry: ["view-all"] })) {
    throw new AccessDenied("That lead doesn't exist.", 404);
  }
  if (input.replyKey && (await hasReplyWithKey(ctx.tx, { inquiryId: inquiry.id }, input.replyKey))) return;
  if (inquiry.status === "CONVERTED") {
    throw new StageError("CONVERTED", "REPLIED", "This lead became a trip: reply on the trip.");
  }
  const guest = {
    customerId: inquiry.customerId,
    name: inquiry.customerName,
    email: inquiry.customerEmail,
    phone: inquiry.customerPhone,
    canText: inquiry.customerCanText,
  };
  if (input.how !== "CALL") assertReachable(input.how, guest);

  if (inquiry.staffUserId === null) {
    requireActorCan(ctx.actor, { inquiry: ["claim"] });
    await checkAssignee(ctx, { customerId: inquiry.customerId, from: null, to: userId });
    if (await inquiryWrites.claimInquiryRow(ctx.tx, inquiry.id, userId)) {
      await logEvent(ctx, {
        inquiryId: inquiry.id,
        type: EVENT_TYPES.INQUIRY_CLAIMED,
        summary: "Inquiry claimed",
        before: { staffUserId: null },
        after: { staffUserId: userId },
      });
    }
  }

  const patch: { status?: "REPLIED"; firstRepliedAt?: Date } = {};
  if (inquiry.firstRepliedAt === null) patch.firstRepliedAt = ctx.now;
  if (inquiry.status === "NEW") {
    assertInquiryMove("NEW", "REPLIED");
    patch.status = "REPLIED";
  }
  if (Object.keys(patch).length > 0) {
    await inquiryWrites.updateInquiry(ctx.tx, inquiry.id, { ...patch, updatedAt: ctx.now });
  }
  const how = HOW[input.how];
  const eventId = await logEvent(ctx, {
    inquiryId: inquiry.id,
    customerId: inquiry.customerId,
    type: EVENT_TYPES.INQUIRY_REPLIED,
    summary: `Replied by ${how.words}`,
    content: text,
    contactMethod: how.method,
    data: {
      ...(input.how === "CALL" ? { logged: true } : { template: "guest.reply", channel: input.how }),
      ...(input.replyKey ? { replyKey: input.replyKey } : {}),
    },
    ...(patch.status ? { before: { status: inquiry.status }, after: { status: patch.status } } : {}),
  });
  if (input.how !== "CALL") {
    queueReply(ctx, {
      channel: input.how,
      guest,
      text,
      tripRef: null,
      links: { customerId: inquiry.customerId, inquiryId: inquiry.id },
      key: `reply:${inquiry.id}:${input.replyKey ?? eventId}`,
    });
  }
};
