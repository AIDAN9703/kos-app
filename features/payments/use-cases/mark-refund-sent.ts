import { logEvent } from "@/features/history/log";
import { getPayment, getRefund } from "@/features/payments/queries/payments.reads";
import { lockPayment, settleHandRefund } from "@/features/payments/queries/payments.writes";
import { DEFAULT_TIMEZONE } from "@/features/trips/queries/trip-sql";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { atLocalMinutes, localDate, type LocalDate } from "@/shared/domain/local-time";
import { STRIPE_PAYMENT_METHODS } from "@/shared/domain/values";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { formatCents, paidCents } from "@/shared/money";
import { sendRefundIssuedFlow } from "./payment-messages.flow";
import { alertIfFullyRefunded } from "./record-refund-result";

const METHOD_WORDS: Record<string, string> = {
  ZELLE: "Zelle",
  CASH: "cash",
  CHECK: "check",
  WIRE: "wire",
  OTHER: "hand",
};

/**
 * Mark sent, for a guest's refund paid back by hand (Money > To pay): staff
 * sent the Zelle, cash or check themselves, and say so here. The PENDING
 * refund the cancel saved (prepareRefund with notSentYet) becomes SUCCEEDED
 * on the day it went out, the paid total drops by it, and the guest is
 * emailed about it unless unticked. A refund already marked sent is left
 * as it is (a double click), and a card refund never moves here: Stripe
 * settles those.
 */
export const markRefundSent: UseCase<
  { refundId: string; sentOn: LocalDate; reference?: string | null; notifyGuest: boolean },
  { tripId: string; amountCents: number; alreadySent: boolean }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { payment: ["refund"] });
  const found = await getRefund(ctx.tx, input.refundId);
  if (!found) throw new AccessDenied("That refund wasn't found.", 404);
  const paid = await getPayment(ctx.tx, found.paymentId);
  if (!paid) throw new AccessDenied("That payment wasn't found.", 404);

  // Lock order: the trip, then the payment, then the refund row (prepareRefund's).
  const trip = await lockTrip(ctx.tx, paid.tripId);
  const payment = await lockPayment(ctx.tx, paid.id);
  const viaStripe =
    payment.method !== null && (STRIPE_PAYMENT_METHODS as readonly string[]).includes(payment.method);
  if (viaStripe || found.kind !== "REFUND" || found.stripeRefundId !== null) {
    throw new RuleError([
      { code: "NOT_HAND_REFUND", message: "Only a refund sent back by hand is marked sent here.", hard: true },
    ]);
  }
  if (found.status === "SUCCEEDED") {
    return { tripId: trip.id, amountCents: found.amountCents, alreadySent: true };
  }
  if (found.status !== "PENDING") {
    throw new RuleError([
      { code: "NOT_PENDING", message: "That refund was cancelled, so there's nothing to mark sent.", hard: true },
    ]);
  }

  const today = localDate(ctx.now, DEFAULT_TIMEZONE);
  if (input.sentOn > today) {
    throw new RuleError([{ code: "SENT_ON", message: "It can't be sent in the future.", hard: true }]);
  }
  // Sent today: now. An earlier day: that day's noon, in the team's zone.
  const refundedAt = input.sentOn === today ? ctx.now : atLocalMinutes(input.sentOn, 12 * 60, DEFAULT_TIMEZONE);

  const facts = (await loadTripMoneyFacts(ctx.tx, [trip.id])).get(trip.id);
  const paidBefore = facts ? paidCents(facts) : 0;
  if (!(await settleHandRefund(ctx.tx, found.id, refundedAt))) {
    return { tripId: trip.id, amountCents: found.amountCents, alreadySent: true };
  }
  const method = (payment.method && METHOD_WORDS[payment.method]) || "hand";
  await logEvent(ctx, {
    tripId: trip.id,
    type: EVENT_TYPES.REFUND_ISSUED,
    summary: `Refund sent by ${method}: ${formatCents(found.amountCents)}`,
    content: input.reference?.trim() ? `Confirmation ${input.reference.trim()}` : null,
    before: { paidCents: paidBefore },
    after: { paidCents: paidBefore - found.amountCents },
    data: { refundId: found.id, paymentId: payment.id, sentOn: input.sentOn, markedSent: true },
  });

  await alertIfFullyRefunded(ctx, trip, paidBefore);
  if (input.notifyGuest) ctx.after(() => sendRefundIssuedFlow({ refundId: found.id }));
  return { tripId: trip.id, amountCents: found.amountCents, alreadySent: false };
};
