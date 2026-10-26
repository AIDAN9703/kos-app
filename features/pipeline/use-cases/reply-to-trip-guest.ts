import { getCustomer } from "@/features/customers/queries/customers.reads";
import { hasReplyWithKey } from "@/features/history/queries/events.reads";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { assertVisible, requireStaff, tripEvent } from "@/features/trips/use-cases/trip-helpers";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { assertReachable, queueReply, replyText, type ReplyChannel } from "./queue-reply";

/**
 * Staff write to a trip's guest from the trip page (PORTALS 6.1 b, 9.3's
 * reply box): an email, or a text with SMS consent. Needs trip:edit. It's on
 * the timeline with their words (Emailed the guest, Texted the guest), and
 * the message goes after commit through the messaging module, keyed on this
 * event. Logging a call or a note stays the trip's own (logTripContact,
 * addTripNote).
 */
export const replyToTripGuest: UseCase<
  {
    tripId: string;
    channel: ReplyChannel;
    text: string;
    /** The reply box's one-time key: a repeat with it sends nothing. */
    replyKey?: string;
  },
  void
> = async (
  ctx,
  input
) => {
  requireStaff(ctx, { trip: ["edit"] });
  const text = replyText(input.text, input.channel);
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  if (input.replyKey && (await hasReplyWithKey(ctx.tx, { tripId: trip.id }, input.replyKey))) return;
  const customer = await getCustomer(ctx.tx, trip.customerId);
  if (!customer) throw new AccessDenied("That trip's guest doesn't exist.", 404);
  const guest = {
    customerId: customer.id,
    name: customer.name,
    email: customer.email,
    phone: customer.phone,
    canText: customer.smsConsentAt !== null && customer.smsOptedOutAt === null,
  };
  assertReachable(input.channel, guest);

  const eventId = await tripEvent(ctx, trip.id, {
    customerId: customer.id,
    type: EVENT_TYPES.CONTACT_LOGGED,
    summary: input.channel === "EMAIL" ? "Emailed the guest" : "Texted the guest",
    content: text,
    contactMethod: input.channel,
    data: {
      template: "guest.reply",
      channel: input.channel,
      ...(input.replyKey ? { replyKey: input.replyKey } : {}),
    },
  });
  queueReply(ctx, {
    channel: input.channel,
    guest,
    text,
    tripRef: formatTripRef(trip.number),
    links: { customerId: customer.id, tripId: trip.id },
    key: `reply:${trip.id}:${input.replyKey ?? eventId}`,
  });
};
