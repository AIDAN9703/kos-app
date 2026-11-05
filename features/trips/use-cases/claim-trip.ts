import { syncTripCommission } from "@/features/commissions/use-cases/sync-trip-commission";
import { checkAssignee } from "@/features/pipeline/use-cases/assignee";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { ConflictError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { lockTrip, updateTrip } from "../queries/trips.writes";
import { assertVisible, requireStaff, tripEvent, tripRef } from "./trip-helpers";

/**
 * The staff member takes an unassigned trip (rule 5.2). Needs trip:claim,
 * and an assignee checkAssignee allows. Claiming one's own trip again does
 * nothing; someone else's is refused.
 */
export const claimTrip: UseCase<{ tripId: string }, void> = async (ctx, input) => {
  const userId = requireStaff(ctx, { trip: ["claim"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  if (trip.staffUserId === userId) return;
  if (trip.staffUserId !== null) {
    throw new ConflictError(`${tripRef(trip)} is already someone else's.`);
  }
  const staff = await checkAssignee(ctx, { customerId: trip.customerId, from: null, to: userId });
  await updateTrip(ctx.tx, trip.id, { staffUserId: userId });
  await tripEvent(ctx, trip.id, {
    type: EVENT_TYPES.CLAIMED,
    summary: `Claimed by ${staff?.name ?? "staff"}`,
    before: { staffUserId: null },
    after: { staffUserId: userId },
  });
  await syncTripCommission(ctx, { tripId: trip.id });
};
