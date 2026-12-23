import { spentCodeNote } from "@/features/offers/domain/offer-rules";
import type { OfferTerms, SpentCode } from "@/features/offers/offer.types";
import { getSpentCode } from "@/features/offers/queries/offers.reads";
import { removeOffer } from "@/features/offers/use-cases/remove-offer";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { charterCentsOf, draftLines } from "../domain/pricing";
import { getTripBoats } from "../queries/trip-boats.reads";
import { lockTripBoats } from "../queries/trip-boats.writes";
import { getLines } from "../queries/trip-lines.reads";
import { lockTrip } from "../queries/trips.writes";
import type { ChangeTripCodeInput, TripLineRow, TripRow } from "../trip.types";
import {
  assertMayChangeTrip,
  assertVisible,
  requireStaffOrSystem,
  tripEvent,
} from "./trip-helpers";
import {
  changeTripOffer,
  offerChangeSummary,
  priceInputFromLines,
  writePricedLines,
  type OfferChange,
} from "./trip-pricing";

/** The priced boats' lines, drafted again around the trip's code, with every other amount kept. */
async function redraft(
  ctx: Ctx,
  trip: TripRow,
  was: readonly TripLineRow[],
  offer: OfferTerms | null,
  change: OfferChange
) {
  const names = new Map((await getTripBoats(ctx.tx, trip.id)).map((b) => [b.id, b.boatName]));
  const lines = draftLines(priceInputFromLines(was, names, trip.serviceFeeBps, offer));
  return writePricedLines(ctx, trip, lines, { was, offer: change });
}

/**
 * The trip's code by itself, with every other amount left as it is: null takes it off, text claims
 * it. priceTrip changes a code too, but it prices every boat, so a request whose length has no
 * rate couldn't lose or gain one until staff had a price for it.
 *
 * Needs trip:price, on the same trips as priceTrip; the claim and the removal refuse one that is
 * past Quoted or has money on it. With no charter priced yet the code waits on the trip (its
 * minimum isn't checked) and the change is logged as trip.details_changed. Else the priced boats'
 * lines are drafted again around it (trip.priced).
 */
export const changeTripCode: UseCase<ChangeTripCodeInput, void> = async (ctx, input) => {
  requireStaffOrSystem(ctx, { trip: ["price"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  assertMayChangeTrip(ctx, trip);
  await lockTripBoats(ctx.tx, trip.id);
  const current = await getLines(ctx.tx, trip.id);
  const priced = current.some((l) => l.kind === "CHARTER");
  const { offer, change } = await changeTripOffer(ctx, trip, input.offerCode, () =>
    priced ? charterCentsOf(current) : null
  );
  if (change === null) return;
  if (!priced) {
    await tripEvent(ctx, trip.id, {
      type: EVENT_TYPES.DETAILS_CHANGED,
      summary: offerChangeSummary(change),
      data: { offer: change },
    });
    return;
  }
  await redraft(ctx, trip, current, offer, change);
};

/**
 * Before a quote's first money is taken online: a code its guest has used up on another trip since
 * (getSpentCode) comes off, and the price without it is saved and logged as any change of code is.
 * Returns the code and the new total, or null when the code stands.
 *
 * It can't refuse the payment itself, which would undo what it wrote: startCheckoutFlow does, once
 * this has committed. The door has checked it's the guest's own trip.
 */
export const takeOffSpentCode: UseCase<
  { tripId: string },
  { spent: SpentCode; totalCents: number } | null
> = async (ctx, { tripId }) => {
  const trip = await lockTrip(ctx.tx, tripId);
  if (trip.stage !== "QUOTED") return null;
  await lockTripBoats(ctx.tx, trip.id);
  const spent = await getSpentCode(ctx.tx, trip.id);
  if (spent === null) return null;
  await removeOffer(ctx, { tripId: trip.id });
  const { totalAfterCents } = await redraft(ctx, trip, await getLines(ctx.tx, trip.id), null, {
    added: null,
    removed: spent.code,
    why: spentCodeNote(spent),
  });
  return { spent, totalCents: totalAfterCents };
};
