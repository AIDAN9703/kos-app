import { EVENT_TYPES } from "@/shared/domain/event-types";
import { RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { lockTrip } from "../queries/trips.writes";
import { assertMayChangeTrip, assertVisible, requireStaff, tripEvent } from "./trip-helpers";

/** A staff note on the trip's timeline. Needs trip:draft until it's booked, then trip:edit. */
export const addTripNote: UseCase<{ tripId: string; content: string }, void> = async (
  ctx,
  input
) => {
  requireStaff(ctx, { trip: ["draft"] });
  const content = input.content.trim();
  if (!content)
    throw new RuleError([{ code: "EMPTY_NOTE", message: "Write the note first.", hard: true }]);
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  assertMayChangeTrip(ctx, trip);
  await tripEvent(ctx, trip.id, {
    type: EVENT_TYPES.NOTE_ADDED,
    summary: "Note added",
    content,
  });
};
