import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { UseCase } from "@/shared/lib/use-case";
import { charterCentsOf, draftLines } from "../domain/pricing";
import { getTripBoats } from "../queries/trip-boats.reads";
import { lockTripBoats } from "../queries/trip-boats.writes";
import { getLines } from "../queries/trip-lines.reads";
import { lockTrip } from "../queries/trips.writes";
import type { ChangeTripCodeInput } from "../trip.types";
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
} from "./trip-pricing";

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
  const names = new Map((await getTripBoats(ctx.tx, trip.id)).map((b) => [b.id, b.boatName]));
  const lines = draftLines(priceInputFromLines(current, names, trip.serviceFeeBps, offer));
  await writePricedLines(ctx, trip, lines, { was: current, offer: change });
};
