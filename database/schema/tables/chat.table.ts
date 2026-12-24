import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { CHAT_SENDERS } from "@/shared/domain/values";
import { createdAt, oneOf, pk, ts } from "../columns";
import { trips } from "./trips.table";
import { users } from "./users.table";

/**
 * Messages on a trip (features/chat, 0097): the guest and the KOS team write
 * to each other, and the trip's key updates post into the same thread.
 * Unlike the other tables, the keys are the columns' own snake_case names:
 * Neon Realtime's live rows carry Postgres's column names, so the live
 * queries read these tables with no aliases and the browser gets the same
 * row shape the server read.
 */

/**
 * A trip's conversation: the guest on one side, the KOS team on the other
 * (admins, and the broker the trip is assigned to). One per trip for now.
 * Each side has one read mark, the team's shared by everyone on it, and the
 * time that side was last emailed about what's waiting.
 */
export const chatConversations = pgTable("chat_conversation", {
  id: pk(),
  trip_id: uuid("trip_id")
    .notNull()
    .unique()
    .references(() => trips.id, { onDelete: "cascade" }),
  created_at: createdAt(),
  /** When its newest line was posted: the inboxes' order. */
  last_message_at: ts("last_message_at").notNull(),
  /** What each side has read: everything posted by then. Null: never opened. */
  guest_read_at: ts("guest_read_at"),
  team_read_at: ts("team_read_at"),
  /** When each side was last emailed that something is waiting (the chat-nudges job). */
  guest_nudged_at: ts("guest_nudged_at"),
  team_nudged_at: ts("team_nudged_at"),
});

/** A line in a thread, as posted. Lines are never edited or deleted. */
export const chatMessages = pgTable(
  "chat_message",
  {
    /** A message's id is made by the browser, so the row it shows while sending and the saved one share it. */
    id: pk(),
    conversation_id: uuid("conversation_id")
      .notNull()
      .references(() => chatConversations.id, { onDelete: "cascade" }),
    /** GUEST or TEAM wrote it; UPDATE is a trip update the app posted (domain/trip-updates.ts). */
    sender: text("sender", { enum: CHAT_SENDERS }).notNull(),
    /** Who wrote it. Null for an update, and once the writer's login is deleted. */
    author_user_id: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    /** Trimmed, 1 to 4,000 characters (chat.validation.ts); an update's words as posted. */
    body: text("body").notNull(),
    /** Came in as a text from the guest's phone, or went out to it as one (0112). */
    by_text: boolean("by_text").notNull().default(false),
    created_at: createdAt(),
  },
  (t) => [
    index("chat_message_conversation_idx").on(t.conversation_id, t.created_at),
    check("chat_message_sender_valid", oneOf(t.sender, CHAT_SENDERS)),
    check("chat_message_body_length", sql`char_length(${t.body}) BETWEEN 1 AND 4000`),
  ]
);
