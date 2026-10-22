import type { UseCase } from "@/shared/lib/use-case";
import { lockTrip } from "../queries/trips.writes";
import { retryReserve } from "./retry-reserve";
import { assertVisible, moneyNow, moveStage, requireStaff } from "./trip-helpers";

/**
 * LOST → REQUESTED. Needs trip:edit. The close reason goes; the trip is
 * quoted again from there. Money that landed while it was Lost can reserve it
 * straight away (reserveIfPaid).
 */
export const reopenTrip: UseCase<{ tripId: string }, void> = async (ctx, input) => {
  requireStaff(ctx, { trip: ["edit"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  const { money } = await moneyNow(ctx, trip.id);
  await moveStage(ctx, trip, "REQUESTED", {
    receivedCents: money.receivedCents,
    patch: { lostReason: null, closedAt: null, closedByUserId: null, closeNote: null },
    summary: "Reopened",
  });
  await retryReserve(ctx, trip.id);
};
