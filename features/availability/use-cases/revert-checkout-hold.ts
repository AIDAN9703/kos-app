import { lockTrip } from "@/features/trips/queries/trips.writes";
import type { UseCase } from "@/shared/lib/use-case";
import { listTripBusyRows } from "../queries/busy-time.reads";
import { deleteTripBusy, setTripBusyKind, type ExpiredHold } from "../queries/busy-time.writes";
import { logHoldsExpired } from "./expired-holds";

/**
 * After a checkout expires: CHECKOUT_HOLD back to QUOTE_HOLD while expires_at is ahead, else
 * deleted (4.3).
 *
 * Each row keeps its own expiry. A deleted one is logged as trip.hold_expired.
 * Rows of other kinds (a quote hold, a clearing payment, a trip) are left alone.
 */
export const revertCheckoutHold: UseCase<{ tripId: string }, void> = async (ctx, input) => {
  const trip = await lockTrip(ctx.tx, input.tripId);
  const rows = await listTripBusyRows(ctx.tx, trip.id);
  const lapsed: ExpiredHold[] = [];
  for (const row of rows) {
    if (row.kind !== "CHECKOUT_HOLD" || row.tripBoatId === null) continue;
    if (row.expiresAt !== null && row.expiresAt.getTime() > ctx.now.getTime()) {
      await setTripBusyKind(ctx.tx, [row.tripBoatId], "QUOTE_HOLD", row.expiresAt);
    } else {
      await deleteTripBusy(ctx.tx, [row.tripBoatId]);
      lapsed.push({
        tripBoatId: row.tripBoatId,
        tripId: trip.id,
        boatId: row.boatId,
        kind: row.kind,
        expiresAt: row.expiresAt,
      });
    }
  }
  if (lapsed.length > 0) await logHoldsExpired(ctx, lapsed);
};
