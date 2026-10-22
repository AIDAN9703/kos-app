import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { getTrip } from "../queries/trips.reads";
import { deleteHiddenTrip, lockTrip } from "../queries/trips.writes";
import { lockTripBoats } from "../queries/trip-boats.writes";

/**
 * Internal (4.3): a hidden Instant Book trip with nothing paid or in flight is deleted.
 *
 * For Stripe, the cron and the system only. Idempotent: a trip already gone,
 * or no longer hidden (it was paid), is { deleted: false }. Its boats, lines,
 * busy rows and events go with it, so it leaves nothing behind (rule 5).
 */
export const deleteAbandonedInstantBook: UseCase<{ tripId: string }, { deleted: boolean }> = async (
  ctx,
  input
) => {
  if (ctx.actor.kind !== "STRIPE" && ctx.actor.kind !== "CRON" && ctx.actor.kind !== "SYSTEM") {
    throw new AccessDenied("Only the checkout clean-up deletes a trip.", 403);
  }
  if (!(await getTrip(ctx.tx, input.tripId))) return { deleted: false };
  const trip = await lockTrip(ctx.tx, input.tripId);
  if (!trip.hiddenUntilPaid) return { deleted: false };
  await lockTripBoats(ctx.tx, trip.id);
  return { deleted: await deleteHiddenTrip(ctx.tx, trip.id) };
};
