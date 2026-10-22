import { logEvent } from "@/features/history/log";
import { getPayment } from "@/features/payments/queries/payments.reads";
import {
  cancelOpenCheckouts,
  insertRefund,
  lockPayment,
} from "@/features/payments/queries/payments.writes";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { MANUAL_PAYMENT_METHODS, type PaymentMethod } from "@/shared/domain/values";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { formatCents, paidCents, refundableCents } from "@/shared/money";
import { expireCheckoutSessionsFlow } from "./expire-checkout-sessions.flow";
import { methodWords } from "./payment-helpers";

const isManual = (m: PaymentMethod | null) =>
  m !== null && (MANUAL_PAYMENT_METHODS as readonly string[]).includes(m);

/**
 * Needs payment:correct; manual methods only. A SUCCEEDED refund of kind
 * CORRECTION for the full amount. The payment row is never edited.
 *
 * A payment that already has refunds or a correction against it can't be
 * corrected as a whole: the money it took would be taken back twice.
 */
export const correctPayment: UseCase<
  { paymentId: string; reason: string; idempotencyKey: string },
  { refundId: string }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { payment: ["correct"] });
  const found = await getPayment(ctx.tx, input.paymentId);
  if (!found) throw new AccessDenied("That payment wasn't found.", 404);
  const trip = await lockTrip(ctx.tx, found.tripId);
  const payment = await lockPayment(ctx.tx, found.id);
  if (payment.state !== "SUCCEEDED" || !isManual(payment.method)) {
    throw new RuleError([
      {
        code: "NOT_MANUAL",
        message: "Only a payment recorded by hand can be corrected. Refund a card payment instead.",
        hard: true,
      },
    ]);
  }
  const facts = (await loadTripMoneyFacts(ctx.tx, [trip.id])).get(trip.id);
  if (!facts) throw new Error(`correctPayment: no money facts for trip ${trip.id}`);
  const refundable = refundableCents(payment.id, facts);

  const refund = await insertRefund(ctx.tx, {
    paymentId: payment.id,
    kind: "CORRECTION",
    amountCents: payment.amountCents,
    status: "SUCCEEDED",
    reason: "MISTAKE",
    note: input.reason,
    decidedByUserId: actorFields(ctx.actor).actorUserId,
    idempotencyKey: input.idempotencyKey,
    refundedAt: ctx.now,
  });
  if (!refund.created) return { refundId: refund.id };
  if (refundable !== payment.amountCents) {
    throw new RuleError([
      {
        code: "HAS_REFUNDS",
        message:
          "This payment already has refunds against it, so it can't be corrected as a whole.",
        hard: true,
      },
    ]);
  }

  await logEvent(ctx, {
    tripId: trip.id,
    type: EVENT_TYPES.PAYMENT_CORRECTED,
    summary: `Payment corrected: the ${formatCents(payment.amountCents)} by ${methodWords(payment.method)} was entered by mistake`,
    content: input.reason,
    before: { paidCents: paidCents(facts) },
    after: { paidCents: paidCents(facts) - payment.amountCents },
    data: { paymentId: payment.id, refundId: refund.id },
  });
  const sessions = await cancelOpenCheckouts(ctx.tx, trip.id); // the amount owed changed
  if (sessions.length > 0) ctx.after(() => expireCheckoutSessionsFlow(sessions));
  return { refundId: refund.id };
};
