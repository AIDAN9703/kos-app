import type { Ctx } from "@/shared/lib/use-case";
import {
  ensureConversation,
  insertMessage,
  markNudged,
  setReadMark,
  touchConversation,
} from "../queries/chat.writes";

/** Twilio's id for a text ("SM" or "MM", then 32 hex digits) as a line's id, so it's saved once. */
export function lineIdOf(sid: string): string | undefined {
  const hex = /^[A-Z]{2}([0-9a-f]{32})$/i.exec(sid)?.[1]?.toLowerCase();
  return hex?.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

/**
 * A guest's text, as their line on the trip's thread. The caller emails the team at once, so the
 * nudge job doesn't write to them about it again within the hour. False when it was already saved.
 */
export async function receiveTextMessage(
  ctx: Ctx,
  text: { tripId: string; sid: string; body: string }
): Promise<boolean> {
  const conversationId = await ensureConversation(ctx.tx, text.tripId, ctx.now);
  const saved = await insertMessage(ctx.tx, {
    id: lineIdOf(text.sid),
    conversationId,
    sender: "GUEST",
    authorUserId: null,
    body: text.body,
    byText: true,
    at: ctx.now,
  });
  if (!saved) return false;
  await touchConversation(ctx.tx, conversationId, ctx.now);
  await setReadMark(ctx.tx, conversationId, "guest", ctx.now);
  await markNudged(ctx.tx, conversationId, "team", ctx.now, ctx.now);
  return true;
}
