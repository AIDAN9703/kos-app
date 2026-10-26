import type { UseCase } from "@/shared/lib/use-case";
import { lockTripBoats, updateTripBoat } from "../queries/trip-boats.writes";
import { lockTrip } from "../queries/trips.writes";
import { retryReserve } from "./retry-reserve";
import { assertVisible, moneyNow, moveStage, requireStaff } from "./trip-helpers";

/**
 * LOST → REQUESTED. Needs trip:edit. The close reason goes; the trip is
 * quoted again from there. Money that landed while it was Lost can reserve it
 * straight away (reserveIfPaid).
 *
 * The owners' OKs go too: they were given for a date the trip released when
 * it was lost (rule 6.4: reconfirm). So a reopened trip with the money in is
 * Reserved, not Confirmed, until staff record each owner's OK again. Captains
 * stay: reserving checks them again (5.5).
 */
export const reopenTrip: UseCase<{ tripId: string }, void> = async (ctx, input) => {
  requireStaff(ctx, { trip: ["edit"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  const withOk = (await lockTripBoats(ctx.tx, trip.id)).filter(
    (b) => b.removedAt === null && b.ownerConfirmedAt !== null
  );
  const { money } = await moneyNow(ctx, trip.id);
  await moveStage(ctx, trip, "REQUESTED", {
    receivedCents: money.receivedCents,
    patch: { lostReason: null, closedAt: null, closedByUserId: null, closeNote: null },
    summary: withOk.length > 0 ? "Reopened: record the owner's OK again" : "Reopened",
    data:
      withOk.length > 0
        ? { ownerOkCleared: withOk.map((b) => ({ tripBoatId: b.id, at: b.ownerConfirmedAt })) }
        : undefined,
  });
  for (const b of withOk) {
    await updateTripBoat(ctx.tx, b.id, {
      ownerConfirmedAt: null,
      ownerConfirmedByUserId: null,
      ownerConfirmationNote: null,
    });
  }
  await retryReserve(ctx, trip.id);
};
