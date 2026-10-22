import { lockTrip } from "@/features/trips/queries/trips.writes";
import type { UseCase } from "@/shared/lib/use-case";
import { listTripBusyRows } from "../queries/busy-time.reads";
import { deleteTripBusy } from "../queries/busy-time.writes";

/**
 * Deletes the trip's busy rows (or only these trip boats'): a trip lost or
 * cancelled, a boat dropped, a bank debit that failed. Only the trip's own
 * rows, removed boats included. The caller logs the event that caused it.
 */
export const releaseTripDates: UseCase<{ tripId: string; tripBoatIds?: string[] }, void> = async (
  ctx,
  input
) => {
  const trip = await lockTrip(ctx.tx, input.tripId);
  const wanted = input.tripBoatIds ? new Set(input.tripBoatIds) : null;
  const rows = await listTripBusyRows(ctx.tx, trip.id);
  const tripBoatIds = rows
    .map((r) => r.tripBoatId)
    .filter((id): id is string => id !== null && (wanted === null || wanted.has(id)));
  await deleteTripBusy(ctx.tx, tripBoatIds);
};
