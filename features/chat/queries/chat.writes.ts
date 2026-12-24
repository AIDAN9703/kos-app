import { and, eq, isNull, lte, or, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { chatConversations, chatMessages } from "@/database/schema";
import type { ChatSender } from "@/shared/domain/values";
import type { ChatSide } from "../domain/chat-access";

/** The chat tables' writes (ARCHITECTURE 1.4: features/chat owns them). */

/**
 * The trip's conversation, made with its first line by whichever comes
 * first: a message from either side or an update. Another first line may
 * have made it a moment ago; its row is there then.
 */
export async function ensureConversation(tx: Tx, tripId: string, at: Date): Promise<string> {
  const [made] = await tx
    .insert(chatConversations)
    .values({ trip_id: tripId, created_at: at, last_message_at: at })
    .onConflictDoNothing({ target: chatConversations.trip_id })
    .returning({ id: chatConversations.id });
  if (made) return made.id;
  const [found] = await tx
    .select({ id: chatConversations.id })
    .from(chatConversations)
    .where(eq(chatConversations.trip_id, tripId))
    .limit(1);
  if (!found) throw new Error(`No conversation for trip ${tripId}`);
  return found.id;
}

/**
 * Saves a line. Returns the id of the transaction that wrote it, the one
 * the browser waits to see on its live query; null when that id is already
 * saved (a send that was replayed).
 */
export async function insertMessage(
  tx: Tx,
  line: {
    /** The browser's id for a message; an update gets a new one. */
    id?: string;
    conversationId: string;
    sender: ChatSender;
    authorUserId: string | null;
    body: string;
    /** It came in, or goes out, as a text. */
    byText?: boolean;
    at: Date;
  }
): Promise<{ txid: string } | null> {
  const [row] = await tx
    .insert(chatMessages)
    .values({
      id: line.id,
      conversation_id: line.conversationId,
      sender: line.sender,
      author_user_id: line.authorUserId,
      body: line.body,
      by_text: line.byText ?? false,
      created_at: line.at,
    })
    .onConflictDoNothing({ target: chatMessages.id })
    .returning({ txid: sql<string>`pg_current_xact_id()::text` });
  return row ?? null;
}

/** Moves the conversation's last-line time (never back). */
export async function touchConversation(tx: Tx, conversationId: string, at: Date): Promise<void> {
  await tx
    .update(chatConversations)
    .set({
      last_message_at: sql`greatest(${chatConversations.last_message_at}, ${at.toISOString()}::timestamptz)`,
    })
    .where(eq(chatConversations.id, conversationId));
}

/** Sets one side's read mark (never back): the guest's, or the whole team's. */
export async function setReadMark(
  tx: Tx,
  conversationId: string,
  side: ChatSide,
  at: Date
): Promise<void> {
  const stamp = sql`${at.toISOString()}::timestamptz`;
  await tx
    .update(chatConversations)
    .set(
      side === "guest"
        ? { guest_read_at: sql`greatest(${chatConversations.guest_read_at}, ${stamp})` }
        : { team_read_at: sql`greatest(${chatConversations.team_read_at}, ${stamp})` }
    )
    .where(eq(chatConversations.id, conversationId));
}

/**
 * Records that one side was emailed at `at`, unless it already was in the
 * hour before (`since`): true when this call recorded it, so only one run
 * sends.
 */
export async function markNudged(
  tx: Tx,
  conversationId: string,
  side: ChatSide,
  at: Date,
  since: Date
): Promise<boolean> {
  const column =
    side === "guest" ? chatConversations.guest_nudged_at : chatConversations.team_nudged_at;
  const rows = await tx
    .update(chatConversations)
    .set(side === "guest" ? { guest_nudged_at: at } : { team_nudged_at: at })
    .where(and(eq(chatConversations.id, conversationId), or(isNull(column), lte(column, since))))
    .returning({ id: chatConversations.id });
  return rows.length > 0;
}
