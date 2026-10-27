import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { StaffAnswerVia } from "@/shared/domain/values";
import type { UseCase } from "@/shared/lib/use-case";
import { staffOwnerYes } from "../domain/confirmation";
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
 * Answer for the owner: they said yes for this boat, by phone or text
 * (rule 6.3, PORTALS 2.2). The note is optional since 0091; owner_answered_via
 * records how. Needs trip:confirm. It can be recorded on any open trip (staff
 * often check with the owner before sending the quote); recording it again
 * updates it. When every boat is ready the trip is CONFIRMED; after commit:
 * guest.trip_confirmed.
 */
export const confirmTripBoat: UseCase<
  { tripBoatId: string; via?: StaffAnswerVia; note?: string | null },
  { tripConfirmed: boolean }
> = async (ctx, input) => {
  const userId = requireStaff(ctx, { trip: ["confirm"] });
  const yes = staffOwnerYes({ at: ctx.now, userId, via: input.via ?? "PHONE", note: input.note });
  const note = yes.ownerConfirmationNote;
  const { trip, boat } = await lockTripOfBoat(ctx, input.tripBoatId);
  assertOpenTrip(trip);
  assertOnTrip(trip, boat);
  await updateTripBoat(ctx.tx, boat.id, yes);
  await tripEvent(ctx, trip.id, {
    tripBoatId: boat.id,
    type: EVENT_TYPES.OWNER_CONFIRMED,
    summary: boat.ownerConfirmedAt ? "Owner's OK recorded again" : "Owner's OK recorded",
    content: note,
    before: {
      ownerConfirmedAt: boat.ownerConfirmedAt,
      via: boat.ownerAnsweredVia,
      note: boat.ownerConfirmationNote,
    },
    after: { ownerConfirmedAt: ctx.now, via: yes.ownerAnsweredVia, note },
  });
  return { tripConfirmed: await confirmIfReady(ctx, trip.id) };
};
