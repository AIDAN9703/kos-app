import { logEvent } from "@/features/history/log";
import { alertTeam } from "@/features/messaging/alerts";
import {
  getPayment,
  getPaymentTripContext,
  getRefund,
} from "@/features/payments/queries/payments.reads";
import {
  cancelOpenCheckouts,
  lockPayment,
  setRefundCredit,
  updateRefund,
  upsertStripeRefund,
} from "@/features/payments/queries/payments.writes";
import type { RefundRow } from "@/features/payments/payment.types";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { OPEN_STAGES, type RefundStatus, type TripStage } from "@/shared/domain/values";
import { AccessDenied } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { formatCents, paidCents } from "@/shared/money";
import { expireCheckoutSessionsFlow } from "./expire-checkout-sessions.flow";
import { adminTripUrl } from "@/features/trips/domain/trip-links";
import { amountLine } from "./payment-helpers";

/**
 * tx2 of a refund: stores Stripe's id and status. On failure the refund is FAILED and its credit
 * line goes. Stripe's webhook may have matched the refund first (by its
 * metadata.refund_id); the status still only moves forward. Stripe usually
 * answers "succeeded" at once, so this is where an app refund lands, and where
 * a full refund on a trip still on is raised.
 */
export const recordRefundResult: UseCase<
  { refundId: string; result: { id: string; status: RefundStatus } | { failure: string } },
  void
> = async (ctx, { refundId, result }) => {
  const found = await getRefund(ctx.tx, refundId);
  if (!found) throw new AccessDenied("That refund wasn't found.", 404);
  const payment = await getPayment(ctx.tx, found.paymentId);
  if (!payment) throw new AccessDenied("That payment wasn't found.", 404);
  const trip = await lockTrip(ctx.tx, payment.tripId);
  await lockPayment(ctx.tx, payment.id);
  const refund = (await getRefund(ctx.tx, refundId)) ?? found;

  if ("failure" in result) {
    if (refund.status !== "PENDING") return;
    await updateRefund(ctx.tx, refund.id, { status: "FAILED" });
    await refundFailed(ctx, trip.id, refund, result.failure);
    return;
  }

  // What was paid before it lands, for the full-refund alert.
  const factsBefore =
    result.status === "SUCCEEDED"
      ? (await loadTripMoneyFacts(ctx.tx, [trip.id])).get(trip.id)
      : undefined;
  const res = await upsertStripeRefund(ctx.tx, {
    stripeRefundId: result.id,
    refundRowId: refund.id,
    paymentId: payment.id,
    amountCents: refund.amountCents,
    status: result.status,
    refundedAt: ctx.now,
  });
  if (res.id !== refund.id) {
    console.error(
      `[Refunds] Stripe refund ${result.id} matched refund ${res.id}, not ${refund.id}`
    );
    return;
  }
  if (!res.statusChanged) return;
  if (!res.live) {
    await refundFailed(ctx, trip.id, refund, `Stripe reports it ${result.status.toLowerCase()}`);
    return;
  }
  if (result.status === "SUCCEEDED") {
    await logEvent(ctx, {
      tripId: trip.id,
      type: EVENT_TYPES.REFUND_SYNCED,
      summary: `Stripe refunded ${formatCents(refund.amountCents)}`,
      before: { status: refund.status },
      after: { status: "SUCCEEDED" },
      data: { refundId: refund.id, stripeRefundId: result.id },
    });
    if (factsBefore) await alertIfFullyRefunded(ctx, trip, paidCents(factsBefore));
  }
};

/**
 * 4.6: a full refund on a trip that's still on alerts the team once. Run in
 * the transaction that took the money back, after the change, with what was
 * paid just before it. True when this change took the trip's last paid money
 * back; the alert's dedupe key keeps it to once per trip.
 */
export async function alertIfFullyRefunded(
  ctx: Ctx,
  trip: { id: string; stage: TripStage },
  paidBeforeCents: number
): Promise<boolean> {
  if (paidBeforeCents <= 0 || !OPEN_STAGES.includes(trip.stage)) return false;
  const facts = (await loadTripMoneyFacts(ctx.tx, [trip.id])).get(trip.id);
  if (!facts || paidCents(facts) > 0) return false;

  // A refund never cancels a trip by itself (rule 9.2): cancelling is the staff's call.
  const context = await getPaymentTripContext(ctx.tx, trip.id);
  ctx.after(() =>
    alertTeam({
      kind: "fully_refunded",
      subject: `Fully refunded, trip still on: ${context?.tripRef ?? "a trip"} · ${context?.customer.name ?? "a guest"}`,
      heading: "Everything paid was refunded, and the trip is still on",
      lines: [
        { label: "Trip", value: context?.tripRef ?? null },
        { label: "Guest", value: context?.customer.name ?? null },
        { label: "Stage", value: context?.stage ?? trip.stage },
      ],
      note: "A refund doesn't cancel the trip. If the trip is off, cancel it on the trip page: that frees the dates and settles the owner's pay.",
      link: adminTripUrl(trip.id),
      tripId: trip.id,
      dedupeKey: `team:fully_refunded:${trip.id}`,
    })
  );
  return true;
}

/**
 * A refund that won't happen: its credit line goes (the price is back), an
 * event, and the team is told. The caller has set the status.
 */
export async function refundFailed(
  ctx: Ctx,
  tripId: string,
  refund: RefundRow,
  why: string
): Promise<void> {
  await setRefundCredit(ctx.tx, { tripId, refundId: refund.id, creditCents: 0 });
  await logEvent(ctx, {
    tripId,
    type: EVENT_TYPES.REFUND_FAILED,
    summary: `Refund of ${formatCents(refund.amountCents)} failed: ${why}`,
    before: { status: refund.status },
    after: { status: "FAILED", creditCents: 0 },
    data: { refundId: refund.id, paymentId: refund.paymentId },
  });
  const sessions = await cancelOpenCheckouts(ctx.tx, tripId); // the price went back up
  if (sessions.length > 0) ctx.after(() => expireCheckoutSessionsFlow(sessions));
  const context = await getPaymentTripContext(ctx.tx, tripId);
  ctx.after(() =>
    alertTeam({
      kind: "refund_failed",
      subject: `Refund failed: ${context?.tripRef ?? "a trip"} · ${context?.customer.name ?? "a guest"}`,
      heading: "A refund didn't go through",
      lines: [
        { label: "Trip", value: context?.tripRef ?? null },
        { label: "Guest", value: context?.customer.name ?? null },
        amountLine(refund.amountCents),
        { label: "Why", value: why },
      ],
      note: "The guest has not been refunded, and any price reduction for it was undone. Try again from the trip page.",
      link: adminTripUrl(tripId),
      tripId,
      dedupeKey: `team:refund_failed:${refund.id}`,
    })
  );
}
