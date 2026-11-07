import type { UseCase } from "@/shared/lib/use-case";
import type { ChatSide } from "../domain/chat-access";
import { NUDGE_EVERY_MS } from "../domain/unread";
import { markNudged } from "../queries/chat.writes";

/**
 * The chat-nudges job claims an email to one side of a trip's conversation
 * before it sends it: the side's nudge time becomes now, unless it was
 * emailed within the hour (then this returns false and nothing is sent).
 */
export const claimChatNudge: UseCase<
  { conversationId: string; side: ChatSide },
  { claimed: boolean }
> = async (ctx, input) => ({
  claimed: await markNudged(
    ctx.tx,
    input.conversationId,
    input.side,
    ctx.now,
    new Date(ctx.now.getTime() - NUDGE_EVERY_MS)
  ),
});
