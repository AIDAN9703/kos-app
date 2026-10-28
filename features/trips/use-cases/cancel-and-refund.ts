import { listPaymentsForTrip } from "@/features/payments/queries/payments.reads";
import { prepareRefund } from "@/features/payments/use-cases/prepare-refund";
import type { CancelReason } from "@/shared/domain/values";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { formatCents, paidCents, sumCents, tripTotalCents } from "@/shared/money";
import { planRefund, refundablePayments } from "@/shared/money/refund-split";
import { getTripBoats } from "../queries/trip-boats.reads";
import { lockTrip } from "../queries/trips.writes";
import { PAYMENT_METHOD_LABELS } from "../trip-presentation";
import { cancelTrip } from "./cancel-trip";
import { setOwnerPay } from "./set-owner-pay";
import { assertVisible, moneyNow, requireStaff } from "./trip-helpers";

export interface CancelAndRefundInput {
  tripId: string;
  reason: CancelReason;
  note?: string | null;
  /** The guest is emailed that it's cancelled, and about each refund. */
  notifyGuest: boolean;
  /** Tell the owner (and the captain): owner.trip_cancelled (default on, PORTALS 10.1 row 17). */
  notifyOwners?: boolean;
  /** The one refund amount; 0 keeps everything. */
  refundCents: number;
  /**
   * Payments paid by hand (Zelle, cash, a check) whose part staff already
   * sent back: recorded now. The other hand-paid parts are saved as pending
   * refunds, to send and then Mark sent from Money > To pay.
   */
  sentPaymentIds: string[];
  /**
   * Each owner's pay, decided with the cancel (trip:owner-pay): saved at the
   * cancel's own moment, so no decision waits on the trip page after.
   */
  ownerPay?: { tripBoatId: string; ownerPayCents: number }[];
  /** The dialog's one-time key; each refund's is this plus its payment. */
  idempotencyKey: string;
}

export interface CancelAndRefundResult {
  /** The card parts saved PENDING, for the flow to send to Stripe after commit. */
  toStripe: { refundId: string; paymentIntentId: string; amountCents: number }[];
  /** Hand-paid parts recorded as sent back. */
  recordedCents: number;
  /** Hand-paid parts staff still have to send back, by method: "Zelle $1,669.04", each a pending refund. */
  toSend: { paymentId: string; amountCents: number; method: string; refundId: string }[];
}

/**
 * Cancel and refund (PORTALS 6.1 j, 9.3): one dialog, one transaction. The
 * trip is cancelled (cancelTrip: dates released, checkouts closed, owner pay
 * waits on a decision), and the one refund amount is split across the
 * payments by planRefund, card first and newest first, each part lowering
 * the price as a cancellation refund does (rule 9.1).
 *
 * Card parts are saved PENDING here and sent to Stripe by the flow after
 * commit. A hand-paid part (Zelle back) is recorded as sent when staff ticked
 * that they sent it; otherwise it's a PENDING refund, said on the
 * cancellation ("$1,669.04 to send back by Zelle"), listed on Money > To pay
 * and settled there by Mark sent (markRefundSent). Pending, it's no longer
 * counted as kept (keptCents), so the owners' shares leave it out.
 *
 * Owner pay decided in the dialog is set once the trip is cancelled
 * (setOwnerPay), at the same moment, so it isn't left waiting on a decision.
 *
 * Needs trip:cancel-paid, payment:refund for any refund, and trip:owner-pay
 * to decide owner pay.
 */
export const cancelAndRefund: UseCase<CancelAndRefundInput, CancelAndRefundResult> = async (
  ctx,
  input
) => {
  requireStaff(ctx, { trip: ["cancel-paid"] });
  if (input.refundCents > 0) requireActorCan(ctx.actor, { payment: ["refund"] });
  const ownerPay = input.ownerPay ?? [];
  if (ownerPay.length > 0) requireActorCan(ctx.actor, { trip: ["owner-pay"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);

  const { facts } = await moneyNow(ctx, trip.id);
  const rows = await listPaymentsForTrip(ctx.tx, trip.id);
  const linked = new Set(rows.filter((p) => p.stripePaymentIntentId !== null).map((p) => p.id));
  const plan = planRefund({
    amountCents: Math.max(0, input.refundCents),
    reason: "CANCELLATION",
    paidCents: paidCents(facts),
    totalCents: tripTotalCents(facts.lines),
    payments: refundablePayments(facts, linked),
  });
  if (plan.unplacedCents > 0) {
    throw new RuleError([
      {
        code: "OVER_REFUNDABLE",
        message:
          plan.refundableCents > 0
            ? `Up to ${formatCents(plan.refundableCents)} can go back from this trip's payments.`
            : "Nothing can go back from this trip's payments here. Refund it in the Stripe Dashboard.",
        hard: true,
      },
    ]);
  }

  const sent = new Set(input.sentPaymentIds);
  const methodOf = (paymentId: string) => {
    const method = rows.find((p) => p.id === paymentId)?.method;
    return method ? PAYMENT_METHOD_LABELS[method] : "hand";
  };
  const unsent = plan.parts
    .filter((p) => !p.viaStripe && !sent.has(p.paymentId))
    .map((p) => ({ paymentId: p.paymentId, amountCents: p.amountCents, method: methodOf(p.paymentId) }));

  await cancelTrip(ctx, {
    tripId: trip.id,
    reason: input.reason,
    note: input.note,
    notifyGuest: input.notifyGuest,
    notifyOwners: input.notifyOwners ?? true,
    alsoSay:
      unsent.length > 0
        ? unsent.map((t) => `${formatCents(t.amountCents)} to send back by ${t.method}`).join(", ")
        : null,
  });

  // Decided now, at the cancel's moment: the decision hold sees it as made.
  const boatIds = new Set((await getTripBoats(ctx.tx, trip.id, { includeRemoved: true })).map((b) => b.id));
  for (const pay of ownerPay) {
    if (!boatIds.has(pay.tripBoatId)) {
      throw new RuleError([{ code: "OWNER_PAY", message: "That boat isn't on this trip.", hard: true }]);
    }
    await setOwnerPay(ctx, { tripBoatId: pay.tripBoatId, ownerPayCents: pay.ownerPayCents, note: "Set with the cancellation" });
  }

  const toStripe: CancelAndRefundResult["toStripe"] = [];
  const toSend: CancelAndRefundResult["toSend"] = [];
  const recorded: number[] = [];
  for (const part of plan.parts) {
    const notSentYet = !part.viaStripe && !sent.has(part.paymentId);
    const prep = await prepareRefund(ctx, {
      paymentId: part.paymentId,
      amountCents: part.amountCents,
      reason: "CANCELLATION",
      note: input.note ?? null,
      creditCents: part.creditCents,
      notifyGuest: input.notifyGuest,
      idempotencyKey: `${input.idempotencyKey}:${part.paymentId}`,
      notSentYet,
    });
    if (notSentYet) {
      const what = unsent.find((u) => u.paymentId === part.paymentId);
      if (what) toSend.push({ ...what, refundId: prep.refundId });
      continue;
    }
    if (prep.stripe) {
      toStripe.push({
        refundId: prep.refundId,
        paymentIntentId: prep.stripe.paymentIntentId,
        amountCents: part.amountCents,
      });
    }
    else recorded.push(part.amountCents);
  }
  return { toStripe, recordedCents: sumCents(recorded), toSend };
};
