import { and, asc, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { events, messages, users } from "@/database/schema";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { ActorKind, ContactMethod, MessageStatus } from "@/shared/domain/values";

/** One line of a timeline: an event row or a message row (rule 14.4). */
export interface TimelineItem {
  id: string;
  at: Date;
  kind: "event" | "message";
  type: string;
  summary: string;
  content: string | null;
  actorName: string | null;
  /** Who acted, for an event: an owner's own answer reads as the owner to viewers who don't see owners. */
  actorKind?: ActorKind;
  data: unknown;
  /** An event's contact method (a logged email, text or call), kept when `data` is hidden from a viewer. */
  contactMethod?: ContactMethod | null;
  messageStatus?: MessageStatus;
}

type TimelineSubject =
  | { tripId: string }
  | { inquiryId: string }
  | { customerId: string }
  | { ownerAccountId: string }
  | { brokerId: string }
  | { subjectUserId: string };

/** What's about a login itself (its access and the details staff changed), shown on their person page. */
const LOGIN_EVENT_TYPES = [
  EVENT_TYPES.ROLES_CHANGED,
  EVENT_TYPES.USER_DEACTIVATED,
  EVENT_TYPES.USER_REACTIVATED,
  EVENT_TYPES.LOGIN_DETAILS_CHANGED,
];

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
  contactMethod: events.contactMethod,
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
  contactMethod: ContactMethod | null;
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
    actorKind: r.actorKind,
    data: r.data,
    contactMethod: r.contactMethod,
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
  if ("brokerId" in s) {
    // Events have no broker column: a broker's edits carry data.brokerId (broker.changed).
    return {
      event: sql`${events.type} = ${EVENT_TYPES.BROKER_CHANGED} and ${events.data}->>'brokerId' = ${s.brokerId}`,
      message: sql`false`,
    };
  }
  if ("subjectUserId" in s) {
    // A login's own rows (roles, deactivation, staff edits to its email, phone or name); its
    // guest and broker rows come through those subjects.
    return {
      event: and(
        eq(events.subjectUserId, s.subjectUserId),
        inArray(events.type, LOGIN_EVENT_TYPES)
      )!,
      message: sql`false`,
    };
  }
  return {
    event: eq(events.ownerAccountId, s.ownerAccountId),
    message: eq(messages.ownerAccountId, s.ownerAccountId),
  };
}

/**
 * The event and message rows of a trip, an inquiry, a customer, an owner, a
 * broker (their edits only) or a login (its access and details), newest first (rule 14.4). A message sits at the time it was first tried;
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
 * Whether a reply with this one-time key is already on the record's timeline
 * (the reply box's key: a double submit, or a retried action, sends once).
 */
export async function hasReplyWithKey(
  q: Queryable,
  subject: { tripId: string } | { inquiryId: string },
  replyKey: string
): Promise<boolean> {
  const on =
    "tripId" in subject
      ? eq(events.tripId, subject.tripId)
      : eq(events.inquiryId, subject.inquiryId);
  const [row] = await q
    .select({ id: events.id })
    .from(events)
    .where(and(on, sql`${events.data}->>'replyKey' = ${replyKey}`))
    .limit(1);
  return row !== undefined;
}

/**
 * Whether the customer's timeline has an event of this type whose data carries
 * this value (a note written once per thing: an email clash once per address).
 */
export async function hasCustomerEventWith(
  q: Queryable,
  f: { customerId: string; type: string; field: string; value: string }
): Promise<boolean> {
  const [row] = await q
    .select({ id: events.id })
    .from(events)
    .where(
      and(
        eq(events.customerId, f.customerId),
        eq(events.type, f.type),
        sql`${events.data}->>${f.field} = ${f.value}`
      )
    )
    .limit(1);
  return row !== undefined;
}

/**
 * Whether the trip's timeline has an event of this type whose data carries
 * this value (a job's once-per-thing key: "No answer from Bayview" once per ask).
 */
export async function hasTripEventWith(
  q: Queryable,
  f: { tripId: string; type: string; field: string; value: string }
): Promise<boolean> {
  const [row] = await q
    .select({ id: events.id })
    .from(events)
    .where(
      and(
        eq(events.tripId, f.tripId),
        eq(events.type, f.type),
        sql`${events.data}->>${f.field} = ${f.value}`
      )
    )
    .limit(1);
  return row !== undefined;
}

/** A boat's time on a trip changed: when, and to what. */
export interface TripBoatMove {
  at: Date;
  startsAt: Date;
  endsAt: Date;
}

/**
 * Each time this boat's hours on its trip changed, oldest first. Only since the last swap: before it
 * the row was another boat's, and maybe another owner's.
 */
export async function listTripBoatMoves(q: Queryable, tripBoatId: string): Promise<TripBoatMove[]> {
  const rows = await q
    .select({ type: events.type, at: events.createdAt, after: events.after })
    .from(events)
    .where(
      and(
        eq(events.tripBoatId, tripBoatId),
        inArray(events.type, [EVENT_TYPES.RESCHEDULED, EVENT_TYPES.BOAT_SWAPPED])
      )
    )
    .orderBy(asc(events.createdAt), asc(events.id));
  const swapped = rows.findLastIndex((r) => r.type === EVENT_TYPES.BOAT_SWAPPED);
  return rows.slice(swapped + 1).flatMap(({ at, after }) => {
    const { startsAt, endsAt } = (after ?? {}) as { startsAt?: string; endsAt?: string };
    const move = { at, startsAt: new Date(startsAt ?? ""), endsAt: new Date(endsAt ?? "") };
    return Number.isNaN(move.startsAt.getTime()) || Number.isNaN(move.endsAt.getTime())
      ? []
      : [move];
  });
}
