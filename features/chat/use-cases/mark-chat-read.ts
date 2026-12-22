import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { chatAuthor, chatWriteRefusal, type ChatSide } from "../domain/chat-access";
import { conversationIdFor } from "../queries/chat.reads";
import { setReadMark } from "../queries/chat.writes";

/**
 * Marks a trip's thread read for the side that opened it (domain/unread.ts):
 * the guest, or the whole KOS team at once. Its lines up to now stop counting
 * as unread for that side. Nothing to mark before the first line.
 */
export const markChatRead: UseCase<{ tripId: string; side: ChatSide }, void> = async (
  ctx,
  input
) => {
  if (!chatAuthor(ctx.actor, input.side)) {
    throw new AccessDenied(chatWriteRefusal(ctx.actor, input.side));
  }
  const conversationId = await conversationIdFor(ctx.tx, input.tripId);
  if (conversationId) await setReadMark(ctx.tx, conversationId, input.side, ctx.now);
};
