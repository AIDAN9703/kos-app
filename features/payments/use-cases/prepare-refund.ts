import { logEvent } from "@/features/history/log";
import { getPayment, getRefund } from "@/features/payments/queries/payments.reads";
import {
  cancelOpenCheckouts,
  insertRefund,
  lockPayment,
  setRefundCredit,
} from "@/features/payments/queries/payments.writes";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { STRIPE_PAYMENT_METHODS, type RefundReason } from "@/shared/domain/values";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, RuleError, type RuleViolation } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import {
  assertCents,
  formatCents,
  paidCents,
  refundableCents,
  tripTotalCents,
} from "@/shared/money";
import { refundCreditCents } from "@/shared/money/refund-split";
import { expireCheckoutSessionsFlow } from "./expire-checkout-sessions.flow";
import { sendRefundIssuedFlow } from "./payment-messages.flow";
import { alertIfFullyRefunded } from "./record-refund-result";

/**
 * tx1 of a refund (4.6): lock the trip, check the amount against what's
 * refundable, insert the refund (PENDING for Stripe, SUCCEEDED for a manual
 * method) and its credit line.
 *
 * A manual refund is staff sending the money back themselves (a Zelle back),
 * so it is done when recorded, unless `notSentYet`: then it's PENDING until
 * staff mark it sent (markRefundSent), and nothing is said to the guest
 * before that. Either way the money is no longer KOS's (keptCents). creditCents (0 … the refund) is how much of it
 * lowers the price. Left out, it follows from why the refund is given
 * (refundCreditCents, rule 9.1): nothing for money paid twice or taken by
 * mistake, otherwise the refund less whatever was overpaid. The idempotency
 * key makes a double click return the first refund.
 */
export const prepareRefund: UseCase<
  {
    paymentId: string;
    amountCents: number;
    reason: RefundReason;
    note?: string | null;
    /** Left out: worked out from the reason (refundCreditCents). */
    creditCents?: number;
    notifyGuest: boolean;
    idempotencyKey: string;
    /** A Zelle, cash or check refund staff haven't sent yet: PENDING until Mark sent. */
    notSentYet?: boolean;
  },
  { refundId: string; stripe: { paymentIntentId: string } | null }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { payment: ["refund"] });
  assertCents(input.amountCents, "amountCents");
  if (input.creditCents !== undefined) assertCents(input.creditCents, "creditCents");
  const found = await getPayment(ctx.tx, input.paymentId);
  if (!found) throw new AccessDenied("That payment wasn't found.", 404);
  const trip = await lockTrip(ctx.tx, found.tripId);
  const payment = await lockPayment(ctx.tx, found.id);
  // The method decides the path. A Stripe payment with no intent (some migrated
  // rows) can't be refunded from here, and is never marked refunded on paper only.
  const viaStripe =
    payment.method !== null &&
    (STRIPE_PAYMENT_METHODS as readonly string[]).includes(payment.method);
  if (viaStripe && payment.stripePaymentIntentId === null) {
    throw new RuleError([
      {
        code: "NO_STRIPE_LINK",
        message:
          "This card payment isn't linked to Stripe. Refund it in the Stripe Dashboard and it will sync.",
        hard: true,
      },
    ]);
  }

  const facts = (await loadTripMoneyFacts(ctx.tx, [trip.id])).get(trip.id);
  if (!facts) throw new Error(`prepareRefund: no money facts for trip ${trip.id}`);
  const refundable = refundableCents(payment.id, facts);
  const totalBefore = tripTotalCents(facts.lines);
  const paidBefore = paidCents(facts);
  const creditCents =
    input.creditCents ??
    refundCreditCents(input.reason, {
      refundCents: Math.max(0, input.amountCents),
      paidBeforeCents: paidBefore,
      totalBeforeCents: totalBefore,
    });

  const toSend = !viaStripe && input.notSentYet === true;
  const done = !viaStripe && !toSend;
  const refund = await insertRefund(ctx.tx, {
    paymentId: payment.id,
    kind: "REFUND",
    amountCents: input.amountCents,
    status: done ? "SUCCEEDED" : "PENDING",
    reason: input.reason,
    note: input.note ?? null,
    needsReview: false,
    decidedByUserId: actorFields(ctx.actor).actorUserId,
    idempotencyKey: input.idempotencyKey,
    refundedAt: done ? ctx.now : null,
  });
  if (!refund.created) {
    // A double click: the first refund, and Stripe again with the same key if it never answered.
    const first = await getRefund(ctx.tx, refund.id);
    const unsent = first?.status === "PENDING" && first.stripeRefundId === null;
    const intent = payment.stripePaymentIntentId;
    return {
      refundId: refund.id,
      stripe: viaStripe && unsent && intent ? { paymentIntentId: intent } : null,
    };
  }

  // Checked against the facts from before the insert; a refusal rolls the insert back.
  const problems: RuleViolation[] = [];
  if (input.amountCents <= 0 || input.amountCents > refundable) {
    problems.push({
      code: "OVER_REFUNDABLE",
      message:
        refundable > 0
          ? `Refund up to ${formatCents(refundable)} from this payment.`
          : "Nothing is left to refund from this payment.",
      hard: true,
    });
  }
  if (creditCents < 0 || creditCents > input.amountCents) {
    problems.push({
      code: "CREDIT_RANGE",
      message: "The price can come down by at most the refund.",
      hard: true,
    });
  }
  if (problems.length > 0) throw new RuleError(problems);

  if (creditCents > 0) {
    await setRefundCredit(ctx.tx, { tripId: trip.id, refundId: refund.id, creditCents });
  }
  await logEvent(ctx, {
    tripId: trip.id,
    type: EVENT_TYPES.REFUND_ISSUED,
    summary:
      `Refund ${viaStripe ? "sent to Stripe" : toSend ? "to send back" : "recorded"}: ${formatCents(input.amountCents)}` +
      (creditCents > 0 ? `, price lowered by ${formatCents(creditCents)}` : ", price unchanged"),
    content: input.note ?? null,
    before: { totalCents: totalBefore, paidCents: paidBefore },
    after: {
      totalCents: totalBefore - creditCents,
      paidCents: done ? paidBefore - input.amountCents : paidBefore,
      creditCents,
    },
    data: { refundId: refund.id, paymentId: payment.id, reason: input.reason, viaStripe, notSentYet: toSend },
  });

  // A manual refund is done now; a Stripe one is checked when Stripe answers (recordRefundResult).
  if (done) await alertIfFullyRefunded(ctx, trip, paidBefore);

  const sessions = await cancelOpenCheckouts(ctx.tx, trip.id); // what's owed changed
  if (sessions.length > 0) ctx.after(() => expireCheckoutSessionsFlow(sessions));
  // A Stripe refund's email waits for Stripe's answer (refundPaymentFlow).
  // A hand refund not sent yet is told to the guest when it's marked sent.
  if (done && input.notifyGuest) ctx.after(() => sendRefundIssuedFlow({ refundId: refund.id }));

  const intent = payment.stripePaymentIntentId;
  return { refundId: refund.id, stripe: viaStripe && intent ? { paymentIntentId: intent } : null };
};
