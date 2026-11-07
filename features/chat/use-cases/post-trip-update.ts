import type { EventInput } from "@/features/history/log";
import type { Ctx } from "@/shared/lib/use-case";
import { TRIP_UPDATE_TYPES, tripUpdateLine } from "../domain/trip-updates";
import { tripUpdateFacts } from "../queries/chat.reads";
import { ensureConversation, insertMessage, touchConversation } from "../queries/chat.writes";

/**
 * Posts a trip event's update line into the trip's thread, for its guest
 * (domain/trip-updates.ts says which events post and their words). logEvent
 * calls it for every event, in the event's transaction and at the event's
 * time, so the line and the event are written or rolled back together, in
 * the order they happened. An update starts the conversation when it's the
 * trip's first line; it's unread for the guest and never for the team.
 */
export async function postTripUpdate(ctx: Ctx, event: EventInput, at: Date): Promise<void> {
  if (!event.tripId || !TRIP_UPDATE_TYPES.has(event.type)) return;
  const facts = await tripUpdateFacts(ctx.tx, event.tripId, event.tripBoatId ?? null);
  const line = facts ? tripUpdateLine(event, facts) : null;
  if (!line) return;
  const conversationId = await ensureConversation(ctx.tx, event.tripId, at);
  await insertMessage(ctx.tx, {
    conversationId,
    sender: "UPDATE",
    authorUserId: null,
    body: line,
    at,
  });
  await touchConversation(ctx.tx, conversationId, at);
}
