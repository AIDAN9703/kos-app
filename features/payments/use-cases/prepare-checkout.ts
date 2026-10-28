import { holdTripDates } from "@/features/availability/use-cases/hold-trip-dates";
import { getTripHold } from "@/features/availability/queries/busy-time.reads";
import { logEvent } from "@/features/history/log";
import {
  getPaymentTripContext,
  listPaymentsForTrip,
} from "@/features/payments/queries/payments.reads";
import {
  closePayment,
  insertPendingStripePayment,
} from "@/features/payments/queries/payments.writes";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { localDate } from "@/shared/domain/local-time";
import { RULES } from "@/shared/domain/policy";
import type { CheckoutOption, TripStage } from "@/shared/domain/values";
import { ConflictError, StageError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { formatCents, tripMoney } from "@/shared/money";
import { describeCheckout } from "./payment-helpers";
import { ownerPayLock } from "@/features/trips/domain/owner-ask";
import { getTripOwnerAskFacts } from "@/features/trips/queries/owner-asks.reads";

const MINUTE_MS = 60_000;

/** A PENDING payment ready for a Checkout Session, or an open one to reuse (reuseUrl). */
export interface PreparedCheckout {
  paymentId: string;
  tripId: string;
  tripRef: string;
  option: CheckoutOption;
  amountCents: number;
  label: string;
  description: string;
  stripeCustomerId: string;
  expiresAt: Date;
  reuseUrl: string | null;
  /** Older open sessions to expire after commit. */
  expireSessionIds: string[];
}

/** Stages a guest can pay in (4.1). */
const PAYABLE_STAGES: readonly TripStage[] = ["QUOTED", "RESERVED", "CONFIRMED", "COMPLETED"];

/**
 * tx1 of a checkout (4.1): lock the trip, check the stage and option, claim or
 * extend CHECKOUT_HOLD, then reuse an open PENDING payment or insert one.
 * A trip with an active boat that has no charter price can't be paid until
 * staff price it (a boat added after the quote).
 *
 * One checkout at a time per trip: an open one for the same option and amount
 * with more than 5 minutes left is reused, and every other open one is
 * cancelled here and its session expired after commit. The guest's Stripe
 * customer must exist already (ensureStripeCustomerFlow runs first).
 */
export const prepareCheckout: UseCase<
  { tripId: string; option: CheckoutOption },
  PreparedCheckout
> = async (ctx, input) => {
  const trip = await lockTrip(ctx.tx, input.tripId);
  const context = await getPaymentTripContext(ctx.tx, trip.id);
  if (!context) throw new Error(`prepareCheckout: trip ${trip.id} has no context`);
  if (!PAYABLE_STAGES.includes(trip.stage)) {
    throw new StageError(trip.stage, trip.stage, `${context.tripRef} can't be paid right now.`);
  }

  const facts = (await loadTripMoneyFacts(ctx.tx, [trip.id])).get(trip.id);
  if (!facts) throw new Error(`prepareCheckout: no money facts for trip ${trip.id}`);
  // sendQuote's NOT_PRICED: a boat added without a price would be reserved at the old total.
  const unpriced = facts.boats.some(
    (b) =>
      b.removedAt === null &&
      !facts.lines.some((l) => l.kind === "CHARTER" && l.tripBoatId === b.tripBoatId)
  );
  if (unpriced) {
    throw new ConflictError(
      `${context.tripRef}'s price is being updated. We'll send you the new total shortly.`
    );
  }
  const money = tripMoney(facts, localDate(ctx.now, context.timezone));
  // On an Ask boat the guest pays only after the owner says yes (PORTALS 7, 14.1).
  const ownerLock = ownerPayLock(await getTripOwnerAskFacts(ctx.tx, trip.id), money.receivedCents);
  if (ownerLock) throw new ConflictError(`${ownerLock} You can pay once the boat says yes.`);
  const offer = money.options.find((o) => o.option === input.option);
  if (!offer) {
    throw new ConflictError("That payment option isn't available any more. Reload the page.");
  }
  const stripeCustomerId = context.customer.stripeCustomerId;
  if (!stripeCustomerId) {
    throw new Error(`prepareCheckout: customer ${context.customer.id} has no Stripe customer yet`);
  }

  const reuseAfter = ctx.now.getTime() + RULES.checkoutReuseMinMinutes * MINUTE_MS;
  const open = (await listPaymentsForTrip(ctx.tx, trip.id)).filter((p) => p.state === "PENDING");
  const reusable = open.find(
    (p) =>
      p.checkoutOption === input.option &&
      p.amountCents === offer.amountCents &&
      Boolean(p.stripeCheckoutUrl) &&
      p.checkoutExpiresAt !== null &&
      p.checkoutExpiresAt.getTime() > reuseAfter
  );
  const expireSessionIds: string[] = [];
  for (const p of open) {
    if (p.id === reusable?.id) continue;
    await closePayment(ctx.tx, p.id, "CANCELLED");
    if (p.stripeCheckoutSessionId) expireSessionIds.push(p.stripeCheckoutSessionId);
  }

  const expiresAt =
    reusable?.checkoutExpiresAt ??
    new Date(ctx.now.getTime() + RULES.checkoutHoldMinutes * MINUTE_MS);

  // Not reserved yet: the dates are held while the guest pays (5.1), never shortened.
  if (trip.stage === "QUOTED") {
    const wanted = new Date(expiresAt.getTime() + RULES.checkoutGraceMinutes * MINUTE_MS);
    const hold = await getTripHold(ctx.tx, trip.id);
    const holdUntil =
      hold?.expiresAt && hold.expiresAt.getTime() > wanted.getTime() ? hold.expiresAt : wanted;
    await holdTripDates(ctx, {
      tripId: trip.id,
      kind: "CHECKOUT_HOLD",
      expiresAt: holdUntil,
      imports: "skip",
    });
  }

  const { label, description, what } = describeCheckout(context, input.option);
  const prepared = {
    tripId: trip.id,
    tripRef: context.tripRef,
    option: input.option,
    amountCents: offer.amountCents,
    label,
    description,
    stripeCustomerId,
    expiresAt,
    expireSessionIds,
  };
  if (reusable?.stripeCheckoutUrl) {
    return { ...prepared, paymentId: reusable.id, reuseUrl: reusable.stripeCheckoutUrl };
  }

  const payment = await insertPendingStripePayment(ctx.tx, {
    tripId: trip.id,
    amountCents: offer.amountCents,
    option: input.option,
    stripeCustomerId,
    createdAt: ctx.now,
  });
  await logEvent(ctx, {
    tripId: trip.id,
    customerId: context.customer.id,
    type: EVENT_TYPES.CHECKOUT_STARTED,
    summary: `Checkout started: ${what}, ${formatCents(offer.amountCents)}`,
    after: { option: input.option, amountCents: offer.amountCents },
    data: { paymentId: payment.id, cancelledSessions: expireSessionIds },
  });
  return { ...prepared, paymentId: payment.id, reuseUrl: null };
};
