import { and, desc, eq, inArray, not, sql, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  boats,
  chatConversations,
  chatMessages,
  customers,
  tripBoats,
  trips,
  users,
} from "@/database/schema";
import { staffDraftSql, tripTimezoneSql } from "@/features/trips/queries/trip-sql";
import type { ChatSender, TripStage } from "@/shared/domain/values";
import { PORTAL_ROLES } from "@/shared/lib/auth/permissions";
import { holdsAnyRoleSql } from "@/shared/lib/auth/role-sql";
import { inboxSide, type ChatInbox, type ChatSide } from "../domain/chat-access";
import { unreadSenders } from "../domain/unread";

/**
 * The chat's reads. Not access-checked: the doors apply the one rule
 * (domain/chat-access.ts) first. threadQuery and inboxQuery are live
 * queries: a door awaits one to read its rows and seals the same builder for
 * Neon Realtime, so both see one query. Live queries select each column
 * under its own name (the chat tables' keys are; another table's column
 * gets its name as the key), alias anything computed, and call nothing like
 * now().
 */

/** How many of a thread's newest lines a page holds. */
const THREAD_LENGTH = 200;

/** How many of the newest conversations an inbox lists (the rest are on their trips' pages). */
const INBOX_LENGTH = 100;

const readMark = (side: ChatSide) =>
  side === "guest" ? chatConversations.guest_read_at : chatConversations.team_read_at;

const nudgedAt = (side: ChatSide) =>
  side === "guest" ? chatConversations.guest_nudged_at : chatConversations.team_nudged_at;

/**
 * A line a broker may read: anything but another broker's message (rule
 * 13.4: a trip a super admin moved from one broker to another shows the new
 * one the guest's messages, the staff's and the updates, never what the old
 * one wrote). The staff are the roles that open the admin portal
 * (PORTAL_ROLES). `line` names the line's sender, its writer and the
 * writer's roles as the query has them.
 */
function seenByBroker(
  brokerId: string,
  line: { sender: SQL; authorId: SQL; authorRole: SQL }
): SQL {
  return sql`NOT (${line.sender} = 'TEAM' AND ${line.authorId} IS DISTINCT FROM ${brokerId}
    AND NOT ${holdsAnyRoleSql(line.authorRole, PORTAL_ROLES)})`;
}

/** The lines one side hasn't read yet, of a conversation in the query (unread.ts says the same). */
function unreadLines(side: ChatSide, after: SQL): SQL {
  return sql`${chatMessages.conversation_id} = ${chatConversations.id}
    AND ${inArray(chatMessages.sender, [...unreadSenders(side)])}
    AND ${chatMessages.created_at} > ${after}`;
}

/**
 * A trip as the chat sees it: what the access rule needs, the thread's
 * header and both sides' read marks (null before the first line, or before
 * that side opened it). Null when there's no such trip.
 */
export async function chatTrip(
  q: Queryable,
  tripId: string
): Promise<{
  guestUserId: string | null;
  assigneeUserId: string | null;
  hidden: boolean;
  draft: boolean;
  guestName: string;
  timezone: string;
  guestReadAt: Date | null;
  teamReadAt: Date | null;
  canText: boolean;
} | null> {
  const [row] = await q
    .select({
      guestUserId: customers.userId,
      assigneeUserId: trips.staffUserId,
      hidden: trips.hiddenUntilPaid,
      draft: staffDraftSql,
      guestName: customers.name,
      timezone: tripTimezoneSql,
      guestReadAt: chatConversations.guest_read_at,
      teamReadAt: chatConversations.team_read_at,
      canText: sql<boolean>`(${customers.phone} IS NOT NULL AND ${customers.smsConsentAt} IS NOT NULL
        AND ${customers.smsOptedOutAt} IS NULL)`,
    })
    .from(trips)
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .leftJoin(chatConversations, eq(chatConversations.trip_id, trips.id))
    .where(eq(trips.id, tripId))
    .limit(1);
  return row ?? null;
}

/** The trip's conversation, or null before its first line. */
export async function conversationIdFor(q: Queryable, tripId: string): Promise<string | null> {
  const [row] = await q
    .select({ id: chatConversations.id })
    .from(chatConversations)
    .where(eq(chatConversations.trip_id, tripId))
    .limit(1);
  return row?.id ?? null;
}

/**
 * Where the team's next message on a trip goes besides the thread: the guest's phone, when the
 * guest's newest line came by text and they haven't replied STOP since. Null when it's the
 * thread alone.
 */
export async function textBackTo(
  q: Queryable,
  conversationId: string
): Promise<{ customerId: string; name: string; phone: string; tripNumber: number } | null> {
  const [row] = await q
    .select({
      byText: chatMessages.by_text,
      customerId: customers.id,
      name: customers.name,
      phone: customers.phone,
      consentAt: customers.smsConsentAt,
      optedOutAt: customers.smsOptedOutAt,
      tripNumber: trips.number,
    })
    .from(chatMessages)
    .innerJoin(chatConversations, eq(chatConversations.id, chatMessages.conversation_id))
    .innerJoin(trips, eq(trips.id, chatConversations.trip_id))
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .where(and(eq(chatMessages.conversation_id, conversationId), eq(chatMessages.sender, "GUEST")))
    .orderBy(desc(chatMessages.created_at), desc(chatMessages.id))
    .limit(1);
  if (!row?.byText || !row.phone || !row.consentAt || row.optedOutAt) return null;
  return { customerId: row.customerId, name: row.name, phone: row.phone, tripNumber: row.tripNumber };
}

/**
 * Live: a trip's thread, newest first (empty before its first line). For a
 * broker (`brokerId`, their login; null for anyone else), without other
 * brokers' messages.
 */
export function threadQuery(q: Queryable, tripId: string, brokerId: string | null) {
  return q
    .select({
      id: chatMessages.id,
      sender: chatMessages.sender,
      body: chatMessages.body,
      by_text: chatMessages.by_text,
      created_at: chatMessages.created_at,
      author_user_id: chatMessages.author_user_id,
      author_name: sql<string | null>`${users.name}`.as("author_name"),
    })
    .from(chatMessages)
    .innerJoin(chatConversations, eq(chatConversations.id, chatMessages.conversation_id))
    .leftJoin(users, eq(users.id, chatMessages.author_user_id))
    .where(
      and(
        eq(chatConversations.trip_id, tripId),
        brokerId
          ? seenByBroker(brokerId, {
              sender: sql`${chatMessages.sender}`,
              authorId: sql`${chatMessages.author_user_id}`,
              authorRole: sql`${users.role}`,
            })
          : undefined
      )
    )
    .orderBy(desc(chatMessages.created_at), desc(chatMessages.id))
    .limit(THREAD_LENGTH);
}

/** Whose trips an inbox covers: the guest's own, every trip, or the ones assigned to `userId`. */
function inboxTrips(inbox: ChatInbox, userId: string): SQL | undefined {
  // The guest's own trips, without the drafts the team hasn't sent them.
  if (inbox === "guest") return and(eq(customers.userId, userId), not(staffDraftSql));
  return inbox === "assigned" ? eq(trips.staffUserId, userId) : undefined;
}

/**
 * Live: an inbox, the newest conversations first. Each row is a trip (its
 * number, stage, guest, first boat still on it, that boat's photo and when
 * it starts, on the trip's clock) with its last line, who wrote it, when
 * that was, who wrote the newest message (updates aside: the guest's awaits
 * the team's reply), and how many lines are unread for the side looking: the guest's
 * own trips ("guest", by `userId`), every trip ("team"), or the trips
 * assigned to `userId` ("assigned"). A team inbox lists a trip once someone
 * has written on it; updates alone don't make it a conversation for the
 * team. A trip still in checkout is never listed. A broker (`brokerId`)
 * reads it without other brokers' messages (rule 13.4): they neither list a
 * trip nor make its last line.
 */
export function inboxQuery(
  q: Queryable,
  inbox: ChatInbox,
  userId: string,
  brokerId: string | null
) {
  const side = inboxSide(inbox);
  const firstBoat = sql`(
    SELECT tb.id FROM trip_boat tb
    WHERE tb.trip_id = ${trips.id} AND tb.removed_at IS NULL
    ORDER BY tb.starts_at, tb.sort_order LIMIT 1
  )`;
  // The conversation's lines this reader sees: for a broker, without other brokers' messages.
  const seen = brokerId
    ? sql` AND ${seenByBroker(brokerId, {
        sender: sql`m.sender`,
        authorId: sql`m.author_user_id`,
        authorRole: sql`a.role`,
      })}`
    : sql``;
  const lines = sql`chat_message m LEFT JOIN "user" a ON a.id = m.author_user_id
    WHERE m.conversation_id = ${chatConversations.id}${seen}`;
  // People's messages: every line but the trip's updates.
  const messages = sql` AND m.sender <> 'UPDATE'`;
  const written = sql`EXISTS (SELECT 1 FROM ${lines}${messages})`;
  const newest = (column: SQL, only: SQL = sql``) =>
    sql`(SELECT ${column} FROM ${lines}${only} ORDER BY m.created_at DESC, m.id DESC LIMIT 1)`;
  // Every line moves the conversation's time; a broker's goes by the lines they see.
  const lastAt = brokerId ? newest(sql`m.created_at`) : sql`${chatConversations.last_message_at}`;
  return q
    .select({
      trip_id: chatConversations.trip_id,
      number: trips.number,
      stage: trips.stage,
      guest_name: sql<string>`${customers.name}`.as("guest_name"),
      boat_name: sql<string | null>`${boats.name}`.as("boat_name"),
      main_image: boats.mainImage,
      starts_at: tripBoats.startsAt,
      timezone: sql<string>`${tripTimezoneSql}`.as("timezone"),
      last_message_at: sql<Date>`${lastAt}`
        .mapWith(chatConversations.last_message_at)
        .as("last_message_at"),
      last_body: sql<string>`${newest(sql`m.body`)}`.as("last_body"),
      last_sender: sql<ChatSender>`${newest(sql`m.sender`)}`.as("last_sender"),
      last_writer: sql<Exclude<ChatSender, "UPDATE"> | null>`${newest(sql`m.sender`, messages)}`.as(
        "last_writer"
      ),
      unread: sql<number>`(
        SELECT count(*)::int FROM ${chatMessages}
        WHERE ${unreadLines(side, sql`coalesce(${readMark(side)}, '-infinity')`)}
      )`.as("unread"),
    })
    .from(chatConversations)
    .innerJoin(trips, eq(trips.id, chatConversations.trip_id))
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .leftJoin(tripBoats, eq(tripBoats.id, firstBoat))
    .leftJoin(boats, eq(boats.id, tripBoats.boatId))
    .where(
      and(
        eq(trips.hiddenUntilPaid, false),
        inboxTrips(inbox, userId),
        side === "team" ? written : undefined
      )
    )
    .orderBy(desc(lastAt), desc(chatConversations.id))
    .limit(INBOX_LENGTH);
}

/**
 * Live: the person's unread count across an inbox's conversations (one row),
 * for their portal's frame: the same lines inboxQuery counts per trip. A
 * line unread for the team is the guest's, so no broker ever counts another
 * broker's message.
 */
export function unreadQuery(q: Queryable, inbox: ChatInbox, userId: string) {
  const side = inboxSide(inbox);
  return q
    .select({ unread: sql<number>`count(*)::int`.as("unread") })
    .from(chatMessages)
    .innerJoin(chatConversations, eq(chatConversations.id, chatMessages.conversation_id))
    .innerJoin(trips, eq(trips.id, chatConversations.trip_id))
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .where(
      and(
        eq(trips.hiddenUntilPaid, false),
        inboxTrips(inbox, userId),
        unreadLines(side, sql`coalesce(${readMark(side)}, '-infinity')`)
      )
    );
}

/**
 * What an update line needs from its trip (domain/trip-updates.ts), read in
 * the event's transaction: the trip now, and the boat and captain on the
 * event's trip boat now. Null when there's no such trip.
 */
export async function tripUpdateFacts(
  q: Queryable,
  tripId: string,
  tripBoatId: string | null
): Promise<{
  stage: TripStage;
  hidden: boolean;
  draft: boolean;
  timezone: string;
  boatCount: number;
  boatName: string | null;
  captainFirstName: string | null;
} | null> {
  const [trip] = await q
    .select({
      stage: trips.stage,
      hidden: trips.hiddenUntilPaid,
      draft: staffDraftSql,
      timezone: tripTimezoneSql,
      // One table selected: the subquery names the trip in full (trip-sql.ts).
      boatCount: sql<number>`(
        SELECT count(*)::int FROM trip_boat tb
        WHERE tb.trip_id = "trip"."id" AND tb.removed_at IS NULL
      )`,
    })
    .from(trips)
    .where(eq(trips.id, tripId))
    .limit(1);
  if (!trip) return null;
  const [boat] = tripBoatId
    ? await q
        .select({ name: boats.name, captainFirstName: users.firstName, captainName: users.name })
        .from(tripBoats)
        .innerJoin(boats, eq(boats.id, tripBoats.boatId))
        .leftJoin(users, eq(users.id, tripBoats.captainUserId))
        .where(and(eq(tripBoats.id, tripBoatId), eq(tripBoats.tripId, tripId)))
        .limit(1)
    : [];
  const captain = boat?.captainFirstName?.trim() || boat?.captainName?.trim().split(/\s+/)[0];
  return {
    ...trip,
    boatName: boat?.name ?? null,
    captainFirstName: captain || null,
  };
}

/**
 * The conversations where one side has lines it hasn't seen, posted since
 * it was last emailed and since `since` (the job's lookback), with what the
 * email needs: the trip, the guest's name and email, and the email of the
 * person the trip is assigned to. A trip still in checkout has none, and a
 * guest is never nudged about a draft the team hasn't sent. The job decides
 * with nudgeDue (domain/unread.ts) which are due.
 */
export async function nudgeCandidates(q: Queryable, side: ChatSide, since: Date) {
  // GREATEST skips the marks that are null.
  const oldestUnseen = sql<Date | null>`(
    SELECT min(${chatMessages.created_at}) FROM ${chatMessages}
    WHERE ${unreadLines(
      side,
      sql`greatest(${readMark(side)}, ${nudgedAt(side)}, ${since.toISOString()}::timestamptz)`
    )}
  )`.mapWith((v: string | null) => (v === null ? null : new Date(v)));
  return q
    .select({
      conversationId: chatConversations.id,
      tripId: trips.id,
      number: trips.number,
      customerId: customers.id,
      guestName: customers.name,
      guestEmail: customers.email,
      assigneeEmail: users.email,
      nudgedAt: nudgedAt(side),
      oldestUnseenAt: oldestUnseen,
    })
    .from(chatConversations)
    .innerJoin(trips, eq(trips.id, chatConversations.trip_id))
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .leftJoin(users, eq(users.id, trips.staffUserId))
    .where(
      and(
        eq(trips.hiddenUntilPaid, false),
        side === "guest" ? not(staffDraftSql) : undefined,
        sql`${oldestUnseen} IS NOT NULL`
      )
    );
}
