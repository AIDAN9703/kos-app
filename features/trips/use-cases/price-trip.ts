import type { OfferTerms } from "@/features/offers/offer.types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { assertNoHardViolations, StageError, type RuleViolation } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { charterCentsOf } from "../domain/pricing";
import { isBooked } from "../domain/stages";
import { getLines } from "../queries/trip-lines.reads";
import { lockTripBoats } from "../queries/trip-boats.writes";
import { lockTrip } from "../queries/trips.writes";
import type { PriceTripInput } from "../trip.types";
import {
  assertMayChangeTrip,
  assertVisible,
  emailData,
  moneyNow,
  queueGuestMessage,
  requireStaffOrSystem,
  tripRef,
} from "./trip-helpers";
import {
  changeTripOffer,
  loadPricingBoats,
  offerWarnings,
  priceBoats,
  pricingWarnings,
  rateCardFloor,
  resolveAddOns,
  writePricedBoats,
  writePricedLines,
} from "./trip-pricing";
import { retryReserve } from "./retry-reserve";

/**
 * Lines through draftLines; owner pay from rates only while it was never set
 * (an amount already there changes only by hand); the discount rule. After
 * commit: open checkouts expire. A booked trip whose balance rose, with
 * notifyGuest, sends guest.balance_changed (rule 9.6); without it, its new
 * price posts nothing in the trip's messages either.
 *
 * Needs trip:price, and a broker prices only until the trip is booked
 * (assertMayChangeTrip). Owner pay by hand needs trip:owner-pay. Rule 13: a
 * discount needs trip:discount (checkDiscount), and so does a charter,
 * cleaning or add-on typed under its listed price (rateCardFloor; an add-on
 * the trip already has may keep its price). Owner pay above a boat's charter
 * is a warning to acknowledge.
 *
 * The trip's code (offerCode: left out keeps it, null takes it off, text
 * claims it) isn't a hand discount: whoever may price the trip may type one
 * that exists, and claimOffer decides whether it works here. Its line is
 * worked out again on every price; a charter under the code's minimum is a
 * warning to acknowledge (offerWarnings), as when a request sent before it had
 * a price gets one.
 *
 * A Requested or Quoted trip that is now paid enough reserves (a lower price
 * can do that). Lost and Cancelled trips can't be repriced; a Completed one can
 * (changes after the trip, rule 9.6).
 */
export const priceTrip: UseCase<
  PriceTripInput,
  { totalCents: number; balanceCents: number; refundDueCents: number; warnings: RuleViolation[] }
> = async (ctx, input) => {
  requireStaffOrSystem(ctx, { trip: ["price"] });
  if (input.boats.some((b) => b.ownerPayCents !== undefined)) {
    requireActorCan(ctx.actor, { trip: ["owner-pay"] }, "Only an admin can set owner pay by hand.");
  }
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  assertMayChangeTrip(ctx, trip);
  if (trip.stage === "LOST" || trip.stage === "CANCELLED") {
    throw new StageError(
      trip.stage,
      trip.stage,
      trip.stage === "LOST"
        ? `${tripRef(trip)} is Lost: reopen it first.`
        : `${tripRef(trip)} is Cancelled: its price can't change.`
    );
  }
  await lockTripBoats(ctx.tx, trip.id);
  const before = await moneyNow(ctx, trip.id);
  const boats = await loadPricingBoats(ctx, trip.id);
  const current = await getLines(ctx.tx, trip.id);
  const addOns = await resolveAddOns(ctx, input.addOns, boats, "staff", current);
  const priceWith = (offer: OfferTerms | null) =>
    priceBoats(
      boats,
      current,
      {
        boats: input.boats,
        addOns,
        offer,
        discountCents: input.discountCents,
        other: input.other,
      },
      trip.serviceFeeBps,
      { rateCardFloor: rateCardFloor(ctx) }
    );
  const { offer, change } = await changeTripOffer(ctx, trip, input.offerCode, () =>
    charterCentsOf(priceWith(null).lines)
  );
  const priced = priceWith(offer);

  const warnings = [
    ...pricingWarnings(
      boats,
      priced.lines,
      new Map(
        priced.boats
          .filter((b) => b.ownerPay !== null)
          .map((b) => [b.tripBoatId, b.ownerPay!.cents])
      )
    ),
    ...offerWarnings(offer, current, priced.lines),
  ];
  assertNoHardViolations(warnings, input.acknowledgeWarnings ?? false);

  // The discount rule (rule 13) is checked as the lines are written. A booked
  // trip's guest hears of the new price only with notifyGuest: by email
  // below, and in the trip's messages (the event's notifyGuest).
  const quiet = isBooked(trip.stage) && !input.notifyGuest;
  const written = await writePricedLines(ctx, trip, priced.lines, {
    was: current,
    offer: change,
    data: quiet ? { notifyGuest: false } : undefined,
  });
  await writePricedBoats(ctx, boats, priced.boats, "trip priced");

  await retryReserve(ctx, trip.id);
  const after = await moneyNow(ctx, trip.id);
  if (
    input.notifyGuest &&
    isBooked(trip.stage) &&
    after.money.balanceCents > before.money.balanceCents
  ) {
    const data = await emailData(ctx, trip.id);
    queueGuestMessage(ctx, {
      template: "guest.balance_changed",
      data: { trip: data, totalBeforeCents: written.totalBeforeCents },
      dedupeKey: `balance_changed:${trip.id}:${written.eventId}`,
      trip: data,
      customerId: trip.customerId,
    });
  }
  return {
    totalCents: after.money.totalCents,
    balanceCents: after.money.balanceCents,
    refundDueCents: after.money.refundDueCents,
    warnings,
  };
};
