import { postTripUpdate } from "@/features/chat/use-cases/post-trip-update";
import type { EventType } from "@/shared/domain/event-types";
import type { ContactMethod } from "@/shared/domain/values";
import { actorFields, type Actor } from "@/shared/lib/auth/actor";
import type { Ctx } from "@/shared/lib/use-case";
import { insertEvent } from "./queries/events.writes";

/**
 * One event row (rule 13.1). Every subject link is optional; money and edit events carry
 * before/after.
 */
export interface EventInput {
  tripId?: string;
  tripBoatId?: string;
  inquiryId?: string;
  customerId?: string;
  ownerAccountId?: string;
  boatId?: string;
  subjectUserId?: string;
  type: EventType;
  summary: string;
  content?: string | null;
  contactMethod?: ContactMethod | null;
  channel?: string | null;
  before?: unknown;
  after?: unknown;
  data?: Record<string, unknown>;
}

/**
 * Where an event came from when the caller doesn't say: the Stripe event, the
 * job, or the system's reason. These actors have no user, so this is the only
 * record of which one acted.
 */
function defaultChannel(actor: Actor): string | null {
  switch (actor.kind) {
    case "STRIPE":
      return actor.eventId ? `stripe:${actor.eventId}` : "stripe";
    case "CRON":
      return `cron:${actor.job}`;
    case "SYSTEM":
      return `system:${actor.reason}`;
    default:
      return null;
  }
}

/** The links the event_has_subject CHECK counts (a trip boat alone isn't enough). */
const hasSubject = (e: EventInput) =>
  Boolean(
    e.tripId || e.inquiryId || e.customerId || e.ownerAccountId || e.boatId || e.subjectUserId
  );

/** How many events were written at each ctx.now (a savepoint's ctx shares its parent's). */
const writtenAt = new WeakMap<Date, number>();

/**
 * When an event is written: ctx.now, plus 1 ms for each event already written
 * at that ctx.now. A use case's events all share ctx.now and their ids are
 * random, so this keeps them in the order they happened on the timeline
 * (rule 14.4), e.g. "Payment recorded" before "Stage changed → Reserved".
 */
function nextEventTime(now: Date): Date {
  const earlier = writtenAt.get(now) ?? 0;
  writtenAt.set(now, earlier + 1);
  return earlier === 0 ? now : new Date(now.getTime() + earlier);
}

/**
 * The one writer of event rows. It fills the actor from ctx, writes in the same
 * transaction (ctx.tx) at ctx.now (see nextEventTime), and returns the id. A
 * trip event the guest should hear about also posts its line into the trip's
 * messages, in the same transaction and at the same time (postTripUpdate).
 */
export async function logEvent(ctx: Ctx, e: EventInput): Promise<string> {
  if (!hasSubject(e)) {
    // A bug in the caller: say which event, instead of the CHECK's bare name.
    throw new Error(
      `Event ${e.type} has no subject (trip, inquiry, customer, owner, boat or user)`
    );
  }
  const createdAt = nextEventTime(ctx.now);
  const id = await insertEvent(ctx.tx, {
    ...e,
    channel: e.channel === undefined ? defaultChannel(ctx.actor) : e.channel,
    ...actorFields(ctx.actor),
    createdAt,
  });
  await postTripUpdate(ctx, e, createdAt);
  return id;
}
