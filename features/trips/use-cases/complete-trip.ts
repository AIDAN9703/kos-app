import { StageError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { getTripBoats } from "../queries/trip-boats.reads";
import { lockTrip } from "../queries/trips.writes";
import { STAGE_LABELS } from "../trip-presentation";
import { assertVisible, moneyNow, moveStage, requireStaffOrSystem, tripRef } from "./trip-helpers";

/**
 * Never before the last boat's end (rule 6.5).
 *
 * A Reserved or Confirmed trip whose boats have all ended becomes Completed;
 * its busy rows stay until their turnaround passes (5.1). With noShow it is a
 * no-show: still completed, the money kept, the owner paid as normal (6.5).
 * Needs trip:edit, or the complete-trips job. For the job, a trip that isn't
 * ready (or is already completed) is { completed: false }; staff are told why.
 */
export const completeTrip: UseCase<
  { tripId: string; noShow?: boolean },
  { completed: boolean }
> = async (ctx, input) => {
  requireStaffOrSystem(ctx, { trip: ["edit"] });
  const staff = ctx.actor.kind === "STAFF";
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  const notReady = (message: string): { completed: false } => {
    if (staff) throw new StageError(trip.stage, "COMPLETED", message);
    return { completed: false };
  };
  if (trip.stage !== "RESERVED" && trip.stage !== "CONFIRMED") {
    return notReady(`A ${STAGE_LABELS[trip.stage]} trip can't be completed.`);
  }
  const boats = await getTripBoats(ctx.tx, trip.id);
  const lastEnd = boats.reduce<Date | null>(
    (max, b) => (max === null || b.endsAt > max ? b.endsAt : max),
    null
  );
  if (lastEnd === null || lastEnd > ctx.now) {
    return notReady(`${tripRef(trip)} completes once its last boat is back.`);
  }
  const { money } = await moneyNow(ctx, trip.id);
  await moveStage(ctx, trip, "COMPLETED", {
    receivedCents: money.receivedCents,
    patch: { completedAt: ctx.now, noShow: input.noShow ?? false },
    summary: input.noShow ? "Completed: the guest didn't show" : "Completed",
  });
  return { completed: true };
};
