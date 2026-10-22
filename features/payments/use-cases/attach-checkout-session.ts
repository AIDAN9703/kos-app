import { holdTripDates } from "@/features/availability/use-cases/hold-trip-dates";
import { getPayment } from "@/features/payments/queries/payments.reads";
import {
  attachSession,
  closePayment,
  lockPayment,
} from "@/features/payments/queries/payments.writes";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { RULES } from "@/shared/domain/policy";
import { AccessDenied, SlotTakenError } from "@/shared/lib/errors";
import { trySavepoint, type UseCase } from "@/shared/lib/use-case";
import { expireCheckoutSessionsFlow } from "./expire-checkout-sessions.flow";

/**
 * tx2 of a checkout: stores the session id, its URL and checkout_expires_at.
 *
 * The session is stored even when the payment was cancelled in between (a
 * price change closed the trip's open checkouts), so a guest who pays it
 * anyway is still found; it is expired after commit, and the flow that made
 * it sends nobody to it.
 *
 * A quote's CHECKOUT_HOLD is pushed out to the session's real expiry + 5
 * minutes (5.1): Stripe's session can end a little later than the hold tx1
 * set. If the dates were taken meanwhile (the hold was gone), the payment is
 * cancelled and the session expired, so nobody pays for dates they can't have.
 */
export const attachCheckoutSession: UseCase<
  { paymentId: string; sessionId: string; url: string; expiresAt: Date },
  void
> = async (ctx, input) => {
  const found = await getPayment(ctx.tx, input.paymentId);
  if (!found) throw new AccessDenied("That payment wasn't found.", 404);
  const trip = await lockTrip(ctx.tx, found.tripId);
  const payment = await lockPayment(ctx.tx, input.paymentId);
  if (payment.stripeCheckoutSessionId === input.sessionId) return;
  if (payment.stripeCheckoutSessionId !== null) {
    throw new Error(
      `attachCheckoutSession: payment ${payment.id} already has session ${payment.stripeCheckoutSessionId}`
    );
  }
  await attachSession(ctx.tx, payment.id, {
    sessionId: input.sessionId,
    url: input.url,
    expiresAt: input.expiresAt,
  });

  let open = payment.state === "PENDING";
  const holdUntil = new Date(input.expiresAt.getTime() + RULES.checkoutGraceMinutes * 60_000);
  if (open && trip.stage === "QUOTED" && holdUntil.getTime() > ctx.now.getTime()) {
    // nextTripBusy never shortens or weakens a row, so this only ever extends the hold.
    const held = await trySavepoint(ctx, (sp) =>
      holdTripDates(sp, {
        tripId: trip.id,
        kind: "CHECKOUT_HOLD",
        expiresAt: holdUntil,
        imports: "skip",
      })
    );
    if (!held.ok) {
      if (!(held.error instanceof SlotTakenError)) throw held.error;
      console.warn(
        `[Checkout] Trip ${trip.id}'s dates were taken before session ${input.sessionId} was stored`
      );
      await closePayment(ctx.tx, payment.id, "CANCELLED");
      open = false;
    }
  }
  if (!open) {
    ctx.after(() => expireCheckoutSessionsFlow([input.sessionId]));
  }
};
