import { syncTripCommission } from "@/features/commissions/use-cases/sync-trip-commission";
import { checkAssignee } from "@/features/pipeline/use-cases/assignee";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { UseCase } from "@/shared/lib/use-case";
import { lockTrip, updateTrip } from "../queries/trips.writes";
import { assertVisible, requireStaff, tripEvent } from "./trip-helpers";

/**
 * Needs trip:assign. Null unassigns. The new assignee is an admin or the
 * guest's own broker (checkAssignee), and the commission follows them.
 */
export const assignTrip: UseCase<{ tripId: string; staffUserId: string | null }, void> = async (
  ctx,
  input
) => {
  requireStaff(ctx, { trip: ["assign"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  if (trip.staffUserId === input.staffUserId) return;
  const staff = await checkAssignee(ctx, {
    customerId: trip.customerId,
    from: trip.staffUserId,
    to: input.staffUserId,
  });
  await updateTrip(ctx.tx, trip.id, { staffUserId: input.staffUserId });
  await tripEvent(ctx, trip.id, {
    type: EVENT_TYPES.ASSIGNED,
    subjectUserId: input.staffUserId ?? undefined,
    summary: staff ? `Assigned to ${staff.name}` : "Unassigned",
    before: { staffUserId: trip.staffUserId },
    after: { staffUserId: input.staffUserId },
  });
  await syncTripCommission(ctx, { tripId: trip.id });
};
