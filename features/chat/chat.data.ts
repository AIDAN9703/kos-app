import "server-only";

import type { SealedLiveQuery } from "@neon/realtime/client";
import { db } from "@/database/client";
import { guestActor, staffActor, type Actor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { getRealtime, type Realtime } from "@/shared/lib/realtime";
import { runUseCase } from "@/shared/lib/use-case";
import { assertSignedIn } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";
import {
  chatAccess,
  chatAuthor,
  chatViewer,
  inboxAccess,
  inboxSide,
  type ChatAccess,
  type ChatInbox,
  type ChatSide,
} from "./domain/chat-access";
import { chatTrip, inboxQuery, threadQuery, unreadQuery } from "./queries/chat.reads";
import * as chatUseCases from "./use-cases";
import type {
  ChatFeed,
  ChatInboxRow,
  ChatMessageRow,
  ChatRootData,
  ChatThread,
  ChatUnreadRow,
  LiveRows,
} from "./chat.types";
import { feedRequestSchema, markReadSchema, sendMessageSchema } from "./chat.validation";

/**
 * The chat's doors: each trip's messages between its guest and the KOS team
 * (PORTALS 3.6, 5.1, 9.3; the guest's profile). Every door applies the one
 * rule (domain/chat-access.ts) to the signed-in person before anything else.
 * Reads come with their live query sealed for that person where the
 * environment has Neon Realtime (shared/lib/realtime.ts).
 */

function allowed(access: ChatAccess): void {
  if (!access.ok) throw new AccessDenied(access.message, access.status);
}

/** The signed-in person on this side of the trip's conversation, as the rule lets them in. */
async function onTrip(tripId: string, side: ChatSide) {
  const user = await assertSignedIn();
  const trip = isUuid(tripId) ? await chatTrip(db, tripId) : null;
  allowed(chatAccess(chatViewer(user), side, trip));
  const actor: Actor = side === "team" ? staffActor(user) : guestActor(user);
  return { user, trip: trip!, actor };
}

/**
 * The person's login when they read the team's side as a broker, not as
 * staff (portal:admin): other brokers' messages are left out (rule 13.4,
 * chat.reads.ts).
 */
function brokerOf(user: SessionUser, side: ChatSide): string | null {
  return side === "team" && !user.isStaff ? user.id : null;
}

/** The signed-in person, when the rule lets them read this inbox. */
async function withInbox(inbox: ChatInbox): Promise<SessionUser> {
  const user = await assertSignedIn();
  allowed(inboxAccess(chatViewer(user), inbox));
  return user;
}

/**
 * A live query's rows, and, where Realtime is on, the same query sealed for
 * this person: the page starts from these rows and the stream takes over.
 */
async function readLive<Row>(
  rows: PromiseLike<Row[]>,
  seal: (realtime: Realtime) => Promise<SealedLiveQuery<Row>>,
  feed: ChatFeed,
  userId: string
): Promise<LiveRows<Row>> {
  const realtime = getRealtime();
  const [read, live] = await Promise.all([rows, realtime ? seal(realtime) : null]);
  return { rows: read, feed, userId, live };
}

/**
 * An inbox: the guest's own trips' conversations (/profile/messages), every
 * trip's (admin Messages), or the trips assigned to the person looking (the
 * broker portal's).
 */
export async function getInbox(inbox: ChatInbox): Promise<LiveRows<ChatInboxRow>> {
  const user = await withInbox(inbox);
  const query = inboxQuery(db, inbox, user.id, brokerOf(user, inboxSide(inbox)));
  return readLive(query, (r) => r.server.seal({ query }), { kind: "inbox", inbox }, user.id);
}

/**
 * What a portal's frame holds for its counts (the circle beside the bell,
 * the avatar, the profile rail): the person's unread count across an inbox,
 * and where Realtime is. It never throws: a read that fails leaves the frame
 * without a count rather than taking the page down.
 */
export async function getChatRoot(inbox: ChatInbox): Promise<ChatRootData> {
  const unread = await getUnread(inbox).catch((error: unknown) => {
    console.error("[chat] unread count", error);
    return null;
  });
  return { realtimeUrl: getRealtime()?.url ?? null, unread };
}

async function getUnread(inbox: ChatInbox): Promise<LiveRows<ChatUnreadRow>> {
  const user = await withInbox(inbox);
  const query = unreadQuery(db, inbox, user.id);
  return readLive(query, (r) => r.server.seal({ query }), { kind: "unread", inbox }, user.id);
}

/** A trip's thread, as this side reads it (empty before its first line). */
export async function getThread(tripId: string, side: ChatSide): Promise<ChatThread> {
  const { user, trip, actor } = await onTrip(tripId, side);
  const query = threadQuery(db, tripId, brokerOf(user, side));
  const thread = await readLive(
    query,
    (r) => r.server.seal({ query }),
    { kind: "thread", tripId, side },
    user.id
  );
  return {
    ...thread,
    tripId,
    side,
    guestName: trip.guestName,
    timezone: trip.timezone,
    readMark: side === "guest" ? trip.guestReadAt : trip.teamReadAt,
    readAt: new Date(),
    writes: chatAuthor(actor, side) !== null,
    canText: trip.canText,
  };
}

/** Sends a message (the trip's first line starts its conversation); returns the txid its page waits for. */
export async function sendMessage(raw: unknown): Promise<{ txid: string | null }> {
  const input = parseOrThrow(sendMessageSchema, raw);
  const { actor } = await onTrip(input.tripId, input.side);
  return runUseCase(chatUseCases.sendChatMessage, input, actor);
}

/** Marks the trip's thread read for the side that has it open. */
export async function markRead(raw: unknown): Promise<void> {
  const input = parseOrThrow(markReadSchema, raw);
  const { actor } = await onTrip(input.tripId, input.side);
  await runUseCase(chatUseCases.markChatRead, input, actor);
}

/**
 * A page's query again, only for the person the page was loaded for (anyone
 * else is a 401) and only while the rule still lets them see it. In an
 * object: a query returned bare from an async function would run.
 */
async function feedQuery(raw: unknown) {
  const { userId, feed } = parseOrThrow(feedRequestSchema, raw);
  const user = await assertSignedIn();
  if (user.id !== userId) throw new AccessDenied("Signed in as someone else.", 401);
  switch (feed.kind) {
    case "thread":
      await onTrip(feed.tripId, feed.side);
      return { query: threadQuery(db, feed.tripId, brokerOf(user, feed.side)) };
    case "inbox":
      await withInbox(feed.inbox);
      return {
        query: inboxQuery(db, feed.inbox, user.id, brokerOf(user, inboxSide(feed.inbox))),
      };
    case "unread":
      await withInbox(feed.inbox);
      return { query: unreadQuery(db, feed.inbox, user.id) };
  }
}

/**
 * The renewal route (app/api/chat/live): the page's query sealed again
 * (feedQuery). So losing access (a trip given to another broker, say) ends
 * a page's live updates within a minute, when its sealed query runs out.
 */
export async function renewLive(
  raw: unknown
): Promise<SealedLiveQuery<ChatMessageRow | ChatInboxRow | ChatUnreadRow>> {
  const { query } = await feedQuery(raw);
  const realtime = getRealtime();
  if (!realtime) throw new AccessDenied("Live updates are off here.", 404);
  return realtime.server.seal({ query });
}

/**
 * The poll route (app/api/chat/rows): where Realtime is off, an open
 * thread, inbox or count reads its rows again (feedQuery), and nothing else
 * on the page is read.
 */
export async function readFeed(
  raw: unknown
): Promise<ChatMessageRow[] | ChatInboxRow[] | ChatUnreadRow[]> {
  const { query } = await feedQuery(raw);
  return query;
}
