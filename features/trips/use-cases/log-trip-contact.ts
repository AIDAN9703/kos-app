import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { ContactMethod } from "@/shared/domain/values";
import { RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { lockTrip } from "../queries/trips.writes";
import { assertMayChangeTrip, assertVisible, requireStaff, tripEvent } from "./trip-helpers";

const METHOD_LABELS: Record<ContactMethod, string> = {
  EMAIL: "Emailed",
  PHONE: "Called",
  SMS: "Texted",
  IN_PERSON: "Met",
  OTHER: "Contacted",
};

/** Logs a call, text or email with the guest. Needs trip:draft until it's booked, then trip:edit. */
export const logTripContact: UseCase<
  { tripId: string; method: ContactMethod; summary: string },
  void
> = async (ctx, input) => {
  requireStaff(ctx, { trip: ["draft"] });
  const summary = input.summary.trim();
  if (!summary) {
    throw new RuleError([
      { code: "EMPTY_CONTACT", message: "Say what was discussed.", hard: true },
    ]);
  }
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  assertMayChangeTrip(ctx, trip);
  await tripEvent(ctx, trip.id, {
    customerId: trip.customerId,
    type: EVENT_TYPES.CONTACT_LOGGED,
    summary: `${METHOD_LABELS[input.method]} the guest`,
    content: summary,
    contactMethod: input.method,
  });
};
