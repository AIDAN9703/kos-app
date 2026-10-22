import type { TripBoatRow, TripRow } from "@/features/trips/trip.types";
import { getTripBoat } from "@/features/trips/queries/trip-boats.reads";
import { lockTripBoat } from "@/features/trips/queries/trip-boats.writes";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { AccessDenied } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

/**
 * The locks every payout write takes first (ARCHITECTURE 2, lock order): the
 * trip, then its trip boat. Holding the trip boat is what makes "is this much
 * still uncovered?" safe to check and act on in the same transaction.
 */
export async function lockForPayout(
  ctx: Ctx,
  tripBoatId: string
): Promise<{ trip: TripRow; tripBoat: TripBoatRow }> {
  const found = await getTripBoat(ctx.tx, tripBoatId);
  if (!found) throw new AccessDenied("That boat isn't on a trip any more.", 404);
  const trip = await lockTrip(ctx.tx, found.tripId);
  const tripBoat = await lockTripBoat(ctx.tx, tripBoatId);
  return { trip, tripBoat };
}

/**
 * The same for several trip boats on several trips: every trip in id order,
 * then every trip boat in id order, so two of these can never wait on each
 * other. Returns the locked trip boats by id.
 */
export async function lockManyForPayout(
  ctx: Ctx,
  tripBoatIds: string[]
): Promise<Map<string, TripBoatRow>> {
  const found: TripBoatRow[] = [];
  for (const id of [...new Set(tripBoatIds)].sort()) {
    const tripBoat = await getTripBoat(ctx.tx, id);
    if (tripBoat) found.push(tripBoat);
  }
  for (const tripId of [...new Set(found.map((tb) => tb.tripId))].sort()) {
    await lockTrip(ctx.tx, tripId);
  }
  const locked = new Map<string, TripBoatRow>();
  for (const tripBoat of found) locked.set(tripBoat.id, await lockTripBoat(ctx.tx, tripBoat.id));
  return locked;
}
