import { db } from "@/database/client";
import { offerViolation, spentCodeWords } from "@/features/offers/domain/offer-rules";
import { getOfferTrip, getSpentCode } from "@/features/offers/queries/offers.reads";
import { lockOffer } from "@/features/offers/queries/offers.writes";
import { cancelCheckoutsWithCode } from "@/features/payments/queries/payments.writes";
import { expireSessions } from "@/features/payments/stripe/checkout";
import { systemActor } from "@/shared/lib/auth/actor";
import { ConflictError, RuleError } from "@/shared/lib/errors";
import { runUseCase, type UseCase } from "@/shared/lib/use-case";
import { fulfillCheckoutFlow } from "./fulfill-checkout.flow";

/** Another tab, a price change or taken dates closed the checkout before its page opened. */
export const TRIP_CHANGED = "Your trip changed while checkout was opening. Please try again.";

/**
 * The guest's other open checkouts with this checkout's code become CANCELLED: the last one opened
 * is the one that can be paid. Returns the Stripe sessions to close after commit: theirs, and any
 * closed here before that Stripe may still have open, so a retry tries those again.
 *
 * Of two opened at the same moment, one closes the other and the other finds itself closed
 * (ConflictError). One whose session isn't attached yet is left to its own flow, which finds the
 * same.
 */
const cancelSameCodeCheckouts: UseCase<{ tripId: string; paymentId: string }, string[]> = async (
  ctx,
  { tripId, paymentId }
) => {
  const trip = await getOfferTrip(ctx.tx, tripId);
  if (!trip?.offerId) return [];
  // Lock order: the offer, then payments.
  const offer = await lockOffer(ctx.tx, trip.offerId);
  const sessions = await cancelCheckoutsWithCode(ctx.tx, {
    paymentId,
    tripId,
    customerId: trip.customerId,
    offerId: offer.id,
    firstBooking: offer.openTo === "FIRST_BOOKING",
    now: ctx.now,
  });
  if (sessions === null) throw new ConflictError(TRIP_CHANGED);
  return sessions;
};

/**
 * Before a checkout's page is handed out: a code works once for each guest, so their other open
 * checkouts with it are closed at Stripe first, and at most one can ever be paid. An abandoned
 * Instant Book trip goes with its checkout, so someone who backed out of one boat and picked
 * another keeps their code.
 *
 * One they had just paid is recorded instead (fulfillCheckoutFlow). That trip has the code now, so
 * this checkout is refused (RuleError, OFFER_…) with nothing charged. Throws too when Stripe
 * couldn't close one: better no checkout than two.
 */
export async function closeSameCodeCheckoutsFlow(checkout: {
  tripId: string;
  paymentId: string;
}): Promise<void> {
  const { tripId, paymentId } = checkout;
  const sessions = await runUseCase(
    cancelSameCodeCheckouts,
    { tripId, paymentId },
    systemActor("same-code-checkouts")
  );
  for (const sessionId of sessions) {
    await expireSessions([sessionId]);
    const { kind } = await fulfillCheckoutFlow(sessionId, "sweeper");
    if (kind === "open") throw new Error(`Checkout session ${sessionId} couldn't be closed`);
  }
  const spent = await getSpentCode(db, tripId);
  if (spent !== null) {
    throw new RuleError([offerViolation({ reason: spent.reason, message: spentCodeWords(spent) })]);
  }
}
