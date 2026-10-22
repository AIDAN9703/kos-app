import { EVENT_TYPES } from "@/shared/domain/event-types";
import { RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { updateTripBoat } from "../queries/trip-boats.writes";
import {
  assertOnTrip,
  assertOpenTrip,
  confirmIfReady,
  lockTripOfBoat,
  requireStaff,
  tripEvent,
} from "./trip-helpers";

/**
 * The owner said yes for this boat, by phone or text, with a note (rule 6.3).
 * Needs trip:confirm. It can be recorded on any open trip (staff often check
 * with the owner before sending the quote); recording it again updates the
 * note. When every boat is ready the trip is CONFIRMED; after commit:
 * guest.trip_confirmed.
 */
export const confirmTripBoat: UseCase<
  { tripBoatId: string; note: string },
  { tripConfirmed: boolean }
> = async (ctx, input) => {
  const userId = requireStaff(ctx, { trip: ["confirm"] });
  const note = input.note.trim();
  if (!note) {
    throw new RuleError([
      { code: "CONFIRMATION_NOTE", message: "Note how the owner confirmed.", hard: true },
    ]);
  }
  const { trip, boat } = await lockTripOfBoat(ctx, input.tripBoatId);
  assertOpenTrip(trip);
  assertOnTrip(trip, boat);
  await updateTripBoat(ctx.tx, boat.id, {
    ownerConfirmedAt: ctx.now,
    ownerConfirmedByUserId: userId,
    ownerConfirmationNote: note,
  });
  await tripEvent(ctx, trip.id, {
    tripBoatId: boat.id,
    type: EVENT_TYPES.OWNER_CONFIRMED,
    summary: boat.ownerConfirmedAt ? "Owner's OK recorded again" : "Owner's OK recorded",
    content: note,
    before: { ownerConfirmedAt: boat.ownerConfirmedAt, note: boat.ownerConfirmationNote },
    after: { ownerConfirmedAt: ctx.now, note },
  });
  return { tripConfirmed: await confirmIfReady(ctx, trip.id) };
};
