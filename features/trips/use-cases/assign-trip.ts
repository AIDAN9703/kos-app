import { EVENT_TYPES } from "@/shared/domain/event-types";
import { RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { getStaffUser } from "../queries/trips.reads";
import { lockTrip, updateTrip } from "../queries/trips.writes";
import { assertVisible, requireStaff, tripEvent } from "./trip-helpers";

/** Needs trip:assign. Null unassigns. The new owner must be an admin or a broker. */
export const assignTrip: UseCase<{ tripId: string; staffUserId: string | null }, void> = async (
  ctx,
  input
) => {
  requireStaff(ctx, { trip: ["assign"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  if (trip.staffUserId === input.staffUserId) return;
  const staff = input.staffUserId === null ? null : await getStaffUser(ctx.tx, input.staffUserId);
  if (input.staffUserId !== null && staff === null) {
    throw new RuleError([
      { code: "NOT_STAFF", message: "Trips go to an admin or a broker.", hard: true },
    ]);
  }
  await updateTrip(ctx.tx, trip.id, { staffUserId: input.staffUserId });
  await tripEvent(ctx, trip.id, {
    type: EVENT_TYPES.ASSIGNED,
    subjectUserId: input.staffUserId ?? undefined,
    summary: staff ? `Assigned to ${staff.name}` : "Unassigned",
    before: { staffUserId: trip.staffUserId },
    after: { staffUserId: input.staffUserId },
  });
};
