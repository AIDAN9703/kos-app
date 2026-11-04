import { syncTripCommission } from "@/features/commissions/use-cases/sync-trip-commission";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { getBrokerName } from "../queries/trips.reads";
import { lockTrip, updateTrip } from "../queries/trips.writes";
import { assertVisible, requireStaff, tripEvent } from "./trip-helpers";

/**
 * The broker who brought the trip in; null is KOS itself. Needs trip:edit:
 * the team's call (a broker's own trips are brought in by them, createTrip).
 */
export const setBroughtBy: UseCase<{ tripId: string; brokerId: string | null }, void> = async (
  ctx,
  input
) => {
  requireStaff(ctx, { trip: ["edit"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  if (trip.broughtByBrokerId === input.brokerId) return;
  const name = input.brokerId === null ? null : await getBrokerName(ctx.tx, input.brokerId);
  if (input.brokerId !== null && name === null) {
    throw new RuleError([{ code: "NO_BROKER", message: "That broker doesn't exist.", hard: true }]);
  }
  await updateTrip(ctx.tx, trip.id, { broughtByBrokerId: input.brokerId });
  // The old broker's unpaid commission goes; a booked trip's new one is written at their rate.
  await syncTripCommission(ctx, { tripId: trip.id });
  await tripEvent(ctx, trip.id, {
    type: EVENT_TYPES.BROUGHT_BY_SET,
    summary: name ? `Brought in by ${name}` : "Brought in by KOS",
    before: { broughtByBrokerId: trip.broughtByBrokerId },
    after: { broughtByBrokerId: input.brokerId },
  });
};
