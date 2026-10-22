import { logEvent } from "@/features/history/log";
import {
  getPayment,
  getRefund,
  getRefundCreditCents,
} from "@/features/payments/queries/payments.reads";
import {
  cancelOpenCheckouts,
  lockPayment,
  setRefundCredit,
  updateRefund,
} from "@/features/payments/queries/payments.writes";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { RefundReason } from "@/shared/domain/values";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { assertCents, formatCents } from "@/shared/money";
import { expireCheckoutSessionsFlow } from "./expire-checkout-sessions.flow";

/**
 * Staff decide whether a refund lowers the price: sets its credit line and clears needs_review.
 * The credit line is the decision (4.6): 0 … the refund's amount. A refund
 * that failed or was cancelled gave nothing back, so it can't lower the price.
 */
export const classifyRefund: UseCase<
  { refundId: string; creditCents: number; reason: RefundReason },
  void
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { payment: ["refund"] });
  assertCents(input.creditCents, "creditCents");
  const found = await getRefund(ctx.tx, input.refundId);
  if (!found) throw new AccessDenied("That refund wasn't found.", 404);
  const payment = await getPayment(ctx.tx, found.paymentId);
  if (!payment) throw new AccessDenied("That payment wasn't found.", 404);
  const trip = await lockTrip(ctx.tx, payment.tripId);
  await lockPayment(ctx.tx, payment.id);
  const refund = (await getRefund(ctx.tx, input.refundId)) ?? found;

  const live = refund.status === "PENDING" || refund.status === "SUCCEEDED";
  const max = refund.kind === "REFUND" && live ? refund.amountCents : 0;
  if (input.creditCents < 0 || input.creditCents > max) {
    throw new RuleError([
      {
        code: "CREDIT_RANGE",
        message:
          max > 0
            ? `The price can come down by 0 to ${formatCents(max)} for this refund.`
            : "This refund gave nothing back, so it can't lower the price.",
        hard: true,
      },
    ]);
  }

  const before = await getRefundCreditCents(ctx.tx, refund.id);
  await setRefundCredit(ctx.tx, {
    tripId: trip.id,
    refundId: refund.id,
    creditCents: input.creditCents,
  });
  await updateRefund(ctx.tx, refund.id, {
    needsReview: false,
    reason: input.reason,
    decidedByUserId: actorFields(ctx.actor).actorUserId,
  });
  await logEvent(ctx, {
    tripId: trip.id,
    type: EVENT_TYPES.REFUND_CREDIT_SET,
    summary:
      input.creditCents > 0
        ? `Refund of ${formatCents(refund.amountCents)} lowers the price by ${formatCents(input.creditCents)}`
        : `Refund of ${formatCents(refund.amountCents)} doesn't lower the price`,
    before: { creditCents: before, reason: refund.reason, needsReview: refund.needsReview },
    after: { creditCents: input.creditCents, reason: input.reason, needsReview: false },
    data: { refundId: refund.id, paymentId: payment.id },
  });
  if (before !== input.creditCents) {
    const sessions = await cancelOpenCheckouts(ctx.tx, trip.id); // the price changed
    if (sessions.length > 0) ctx.after(() => expireCheckoutSessionsFlow(sessions));
  }
};
