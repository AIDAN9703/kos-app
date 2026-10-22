import { desc, eq, or, sql, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { events, messages, trips, users } from "@/database/schema";
import type { ActorKind, MessageStatus } from "@/shared/domain/values";

/** One line of a timeline: an event row or a message row (rule 14.4). */
export interface TimelineItem {
  id: string;
  at: Date;
  kind: "event" | "message";
  type: string;
  summary: string;
  content: string | null;
  actorName: string | null;
  data: unknown;
  messageStatus?: MessageStatus;
}

type TimelineSubject =
  | { tripId: string }
  | { inquiryId: string }
  | { customerId: string }
  | { ownerAccountId: string };

const DEFAULT_LIMIT = 200;

/** Who acted, for actors with no user. */
const NO_USER_NAMES: Partial<Record<ActorKind, string>> = {
  STRIPE: "Stripe",
  CRON: "Automatic",
  SYSTEM: "System",
};

const eventColumns = {
  id: events.id,
  at: events.createdAt,
  type: events.type,
  summary: events.summary,
  content: events.content,
  data: events.data,
  actorKind: events.actorKind,
  userName: users.name,
  userEmail: users.email,
};

function toEventItem(r: {
  id: string;
  at: Date;
  type: string;
  summary: string;
  content: string | null;
  data: unknown;
  actorKind: ActorKind;
  userName: string | null;
  userEmail: string | null;
}): TimelineItem {
  return {
    id: r.id,
    at: r.at,
    kind: "event",
    type: r.type,
    summary: r.summary,
    content: r.content,
    actorName: r.userName?.trim() || r.userEmail || NO_USER_NAMES[r.actorKind] || null,
    data: r.data,
  };
}

/** "Email to maria@example.com: Payment received — KOS-1042", "Text to +1…: Trip details". */
function messageSummary(r: {
  channel: string;
  toAddress: string;
  subject: string | null;
  template: string;
}): string {
  const what = r.subject ?? humanizeTemplate(r.template);
  return `${r.channel === "SMS" ? "Text" : "Email"} to ${r.toAddress}: ${what}`;
}

/** "guest.trip_details" → "Trip details". */
function humanizeTemplate(template: string): string {
  const words = (template.split(".").pop() ?? template).replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function subjectFilters(s: TimelineSubject): { event: SQL; message: SQL } {
  if ("tripId" in s)
    return { event: eq(events.tripId, s.tripId), message: eq(messages.tripId, s.tripId) };
  if ("inquiryId" in s) {
    return {
      event: eq(events.inquiryId, s.inquiryId),
      message: eq(messages.inquiryId, s.inquiryId),
    };
  }
  if ("customerId" in s) {
    return {
      event: eq(events.customerId, s.customerId),
      message: eq(messages.customerId, s.customerId),
    };
  }
  return {
    event: eq(events.ownerAccountId, s.ownerAccountId),
    message: eq(messages.ownerAccountId, s.ownerAccountId),
  };
}

/**
 * The event and message rows of a trip, an inquiry, a customer or an owner,
 * newest first (rule 14.4). A message sits at the time it was first tried;
 * its status (sent, skipped, failed) is on the item. One use case's events
 * are 1 ms apart (logEvent), so they read in the order they were written.
 */
export async function listTimeline(
  q: Queryable,
  s: TimelineSubject,
  limit: number = DEFAULT_LIMIT
): Promise<TimelineItem[]> {
  const where = subjectFilters(s);
  // One query at a time: q may be a transaction (ARCHITECTURE 2, rule 3).
  const eventRows = await q
    .select(eventColumns)
    .from(events)
    .leftJoin(users, eq(users.id, events.actorUserId))
    .where(where.event)
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(limit);
  const messageRows = await q
    .select({
      id: messages.id,
      at: messages.createdAt,
      template: messages.template,
      channel: messages.channel,
      toAddress: messages.toAddress,
      subject: messages.subject,
      status: messages.status,
      attempts: messages.attempts,
      redirectedTo: messages.redirectedTo,
      skippedReason: messages.skippedReason,
      error: messages.error,
      sentAt: messages.sentAt,
    })
    .from(messages)
    .where(where.message)
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(limit);

  const items: TimelineItem[] = [
    ...eventRows.map(toEventItem),
    ...messageRows.map(
      (r): TimelineItem => ({
        id: r.id,
        at: r.at,
        kind: "message",
        type: r.template,
        summary: messageSummary(r),
        content: null,
        actorName: null,
        data: {
          channel: r.channel,
          template: r.template,
          to: r.toAddress,
          subject: r.subject,
          attempts: r.attempts,
          sentAt: r.sentAt,
          redirectedTo: r.redirectedTo,
          skippedReason: r.skippedReason,
          error: r.error,
        },
        messageStatus: r.status,
      })
    ),
  ];
  return items.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
}

/**
 * The newest events across the business, for the dashboard. Events of a
 * hidden Instant Book trip (still in checkout) are left out (risk 16).
 */
export async function listRecentActivity(q: Queryable, limit: number): Promise<TimelineItem[]> {
  const rows = await q
    .select(eventColumns)
    .from(events)
    .leftJoin(users, eq(users.id, events.actorUserId))
    .leftJoin(trips, eq(trips.id, events.tripId))
    .where(or(sql`${events.tripId} IS NULL`, eq(trips.hiddenUntilPaid, false)))
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(limit);
  return rows.map(toEventItem);
}
