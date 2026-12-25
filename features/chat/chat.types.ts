import type { SealedLiveQuery } from "@neon/realtime/client";
import type { ChatSender, TripStage } from "@/shared/domain/values";
import type { ChatInbox, ChatSide } from "./domain/chat-access";

/**
 * The chat's view models (client-safe). Rows keep Postgres's column names:
 * the server reads them, and Neon Realtime sends them live, in one shape.
 */

/** A line in a trip's thread: a message from the guest or the team, or an update. */
export interface ChatMessageRow {
  id: string;
  sender: ChatSender;
  body: string;
  /** It came in from the guest's phone as a text, or went out to it as one. */
  by_text: boolean;
  created_at: Date;
  /** Null for an update, and once the writer's login is deleted. */
  author_user_id: string | null;
  author_name: string | null;
}

/** A trip's conversation in an inbox. */
export interface ChatInboxRow {
  trip_id: string;
  /** The trip's number (KOS-1005). */
  number: number;
  /** The trip's stage, for the team's chip. */
  stage: TripStage;
  guest_name: string;
  /** The first boat still on the trip, its photo, and when it starts (on `timezone`'s clock). */
  boat_name: string | null;
  main_image: string | null;
  starts_at: Date | null;
  timezone: string;
  last_message_at: Date;
  last_body: string;
  /** Who wrote the last line (an update's is "UPDATE"): "You:" on the guest's row, "Team:" on the team's. */
  last_sender: ChatSender;
  /**
   * Who wrote the newest message, updates aside (null: nobody has written):
   * the guest's means the team owes them an answer ("Awaiting reply").
   */
  last_writer: Exclude<ChatSender, "UPDATE"> | null;
  /** Lines unread for the side looking (domain/unread.ts). */
  unread: number;
}

/** The person's unread count across an inbox (one row): their portal's frame. */
export interface ChatUnreadRow {
  unread: number;
}

/**
 * Which query a page holds: what the renewal route seals again and, where
 * Realtime is off, what the page reads again (app/api/chat).
 */
export type ChatFeed =
  | { kind: "thread"; tripId: string; side: ChatSide }
  | { kind: "inbox"; inbox: ChatInbox }
  | { kind: "unread"; inbox: ChatInbox };

/** Rows as the server read them for one person, and how the page keeps them current. */
export interface LiveRows<Row> {
  rows: Row[];
  feed: ChatFeed;
  /** Who the page was loaded for: a renewal or a read again for anyone else is refused. */
  userId: string;
  /** The query sealed for that person, kept live; null where Realtime is off. */
  live: SealedLiveQuery<Row> | null;
}

/** A trip's thread, as one side reads it. */
export interface ChatThread extends LiveRows<ChatMessageRow> {
  tripId: string;
  /** The side reading: its own lines sit on the right. */
  side: ChatSide;
  guestName: string;
  /** The trip's clock: the guest reads the lines on it, the team on its own (readerClock). */
  timezone: string;
  /** The side's read mark when the page was read (null: never opened). */
  readMark: Date | null;
  /** When the server read it: the clock times are worded against until the browser's takes over. */
  readAt: Date;
  /**
   * The reader writes on this side (chatAuthor): the composer shows, and
   * opening it marks it read. Finance read the team's side without either.
   */
  writes: boolean;
  /** The guest can be texted: the team's answer to a text goes back as one (sendChatMessage). */
  canText: boolean;
}

/** What a portal's frame holds: the Realtime address (null where it's off) and the person's unread count. */
export interface ChatRootData {
  realtimeUrl: string | null;
  /** Null when it couldn't be read: the frame shows no count rather than failing. */
  unread: LiveRows<ChatUnreadRow> | null;
}
