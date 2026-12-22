import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { chatAuthor, chatWriteRefusal, type ChatSide } from "../domain/chat-access";
import {
  ensureConversation,
  insertMessage,
  setReadMark,
  touchConversation,
} from "../queries/chat.writes";

/**
 * A message on a trip, from its guest or the KOS team. The first line on
 * the trip starts its conversation. Writing marks it read for the writer's
 * side, who has seen it. No event row: the message is its own record.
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
  const saved = await insertMessage(ctx.tx, {
    id: input.messageId,
    conversationId,
    sender: input.side === "guest" ? "GUEST" : "TEAM",
    authorUserId,
    body: input.body,
    at: ctx.now,
  });
  if (!saved) return { txid: null };
  await touchConversation(ctx.tx, conversationId, ctx.now);
  await setReadMark(ctx.tx, conversationId, input.side, ctx.now);
  return { txid: saved.txid };
};
