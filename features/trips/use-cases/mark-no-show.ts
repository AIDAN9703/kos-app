import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { UseCase } from "@/shared/lib/use-case";
import { lockTrip, updateTrip } from "../queries/trips.writes";
import { completeTrip } from "./complete-trip";
import { assertVisible, requireStaff, tripEvent } from "./trip-helpers";

/**
 * The guest didn't come: the trip completes as a no-show (rule 6.5), or a
 * trip the job already completed is marked as one. Needs trip:edit; never
 * before the trip's last boat is back. Marking it twice does nothing.
 */
export const markNoShow: UseCase<{ tripId: string }, void> = async (ctx, input) => {
  requireStaff(ctx, { trip: ["edit"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  if (trip.stage !== "COMPLETED") {
    await completeTrip(ctx, { tripId: trip.id, noShow: true });
    return;
  }
  if (trip.noShow) return;
  await updateTrip(ctx.tx, trip.id, { noShow: true });
  await tripEvent(ctx, trip.id, {
    type: EVENT_TYPES.DETAILS_CHANGED,
    summary: "Marked as a no-show",
    before: { noShow: false },
    after: { noShow: true },
  });
};
