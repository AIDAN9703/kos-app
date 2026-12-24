import { queueReply, replyText } from "@/features/pipeline/use-cases/queue-reply";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { chatAuthor, chatWriteRefusal, type ChatSide } from "../domain/chat-access";
import { textBackTo } from "../queries/chat.reads";
import {
  ensureConversation,
  insertMessage,
  markNudged,
  setReadMark,
  touchConversation,
} from "../queries/chat.writes";

/**
 * A message on a trip, from its guest or the KOS team. The first line on
 * the trip starts its conversation. Writing marks it read for the writer's
 * side, who has seen it. No event row: the message is its own record.
 * When the guest's newest line came by text, the team's goes to their phone
 * too, and no email tells them to come and read it.
 * Returns the transaction id the browser waits for on its live query; null
 * when this message id was already saved.
 */
export const sendChatMessage: UseCase<
  { tripId: string; side: ChatSide; messageId: string; body: string },
  { txid: string | null }
> = async (ctx, input) => {
  const authorUserId = chatAuthor(ctx.actor, input.side);
  if (!authorUserId) throw new AccessDenied(chatWriteRefusal(ctx.actor, input.side));
  const conversationId = await ensureConversation(ctx.tx, input.tripId, ctx.now);
  const guest = input.side === "team" ? await textBackTo(ctx.tx, conversationId) : null;
  const body = guest ? replyText(input.body, "SMS") : input.body;
  const saved = await insertMessage(ctx.tx, {
    id: input.messageId,
    conversationId,
    sender: input.side === "guest" ? "GUEST" : "TEAM",
    authorUserId,
    body,
    byText: guest !== null,
    at: ctx.now,
  });
  if (!saved) return { txid: null };
  await touchConversation(ctx.tx, conversationId, ctx.now);
  await setReadMark(ctx.tx, conversationId, input.side, ctx.now);
  if (guest) {
    await markNudged(ctx.tx, conversationId, "guest", ctx.now, ctx.now);
    queueReply(ctx, {
      channel: "SMS",
      guest: { ...guest, email: null, canText: true },
      text: body,
      tripRef: formatTripRef(guest.tripNumber),
      links: { customerId: guest.customerId, tripId: input.tripId },
      key: `chat:${input.messageId}`,
    });
  }
  return { txid: saved.txid };
};
