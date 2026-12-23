import { overLimitNote } from "@/features/offers/domain/offer-rules";
import { getTripOfferUse } from "@/features/offers/queries/offers.reads";
import type { UseCase } from "@/shared/lib/use-case";
import { NO_OWNER_ANSWER } from "../domain/confirmation";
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
 *
 * The trip keeps its code, and counts as a use of it again. That can take the
 * offer past its limit, which never refuses: `note` says so for staff, or is
 * null. The trip page keeps saying it (TripPageVM.offer).
 */
export const reopenTrip: UseCase<{ tripId: string }, { note: string | null }> = async (
  ctx,
  input
) => {
  requireStaff(ctx, { trip: ["edit"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  const active = (await lockTripBoats(ctx.tx, trip.id)).filter((b) => b.removedAt === null);
  const withOk = active.filter((b) => b.ownerConfirmedAt !== null);
  const { money } = await moneyNow(ctx, trip.id);
  await moveStage(ctx, trip, "REQUESTED", {
    receivedCents: money.receivedCents,
    patch: {
      lostReason: null,
      closedAt: null,
      closedByUserId: null,
      closeNote: null,
      bookedAt: null,
    },
    summary: withOk.length > 0 ? "Reopened: record the owner's OK again" : "Reopened",
    data:
      withOk.length > 0
        ? { ownerOkCleared: withOk.map((b) => ({ tripBoatId: b.id, at: b.ownerConfirmedAt })) }
        : undefined,
  });
  // Every answer and ask goes, so no older answer link works on the reopened trip.
  for (const b of active) {
    if (b.ownerConfirmedAt === null && b.ownerDeclinedAt === null && b.ownerAskedAt === null) continue;
    await updateTripBoat(ctx.tx, b.id, { ...NO_OWNER_ANSWER, ownerAskedAt: null, ownerAnswerDueAt: null });
  }
  await retryReserve(ctx, trip.id);
  const use = trip.offerId ? await getTripOfferUse(ctx.tx, trip.id) : null;
  return { note: use && overLimitNote(use) };
};
