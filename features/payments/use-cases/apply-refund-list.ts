import type Stripe from "stripe";
import { logEvent } from "@/features/history/log";
import { alertTeam } from "@/features/messaging/alerts";
import {
  getPaymentByIntent,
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
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { UseCase } from "@/shared/lib/use-case";
import { formatCents, paidCents, suggestRefundCreditCents, tripTotalCents } from "@/shared/money";
import { mapRefundStatus } from "../payment.types";
import { expireCheckoutSessionsFlow } from "./expire-checkout-sessions.flow";
import { adminTripUrl } from "@/features/trips/domain/trip-links";
import { amountLine } from "./payment-helpers";
import { alertIfFullyRefunded, refundFailed } from "./record-refund-result";

/**
 * Upserts Stripe's refunds for an intent, forward-only (4.6). A Dashboard
 * refund arrives needing review, with the suggested credit line.
 *
 * The suggestion is worked out refund by refund, oldest first, against what
 * was paid and owed just before each one (rule 9.1). A refund that fails or
 * is cancelled loses its credit line. fullyRefundedAndStillOn is true only for
 * the call that took the trip's last paid money back while it is still open;
 * that call alerts the team after commit (alertIfFullyRefunded).
 */
export const applyRefundList: UseCase<
  { paymentIntentId: string; refunds: Stripe.Refund[] },
  { fullyRefundedAndStillOn: boolean }
> = async (ctx, input) => {
  const found = await getPaymentByIntent(ctx.tx, input.paymentIntentId);
  if (!found) {
    console.warn(
      `[Refunds] Refunds for intent ${input.paymentIntentId}, which pays for nothing we know`
    );
    return { fullyRefundedAndStillOn: false };
  }
  const trip = await lockTrip(ctx.tx, found.tripId);
  const payment = await lockPayment(ctx.tx, found.id);
  const factsBefore = (await loadTripMoneyFacts(ctx.tx, [trip.id])).get(trip.id);
  if (!factsBefore) throw new Error(`applyRefundList: no money facts for trip ${trip.id}`);
  const paidAtStart = paidCents(factsBefore);
  let paidBefore = paidAtStart;
  let totalBefore = tripTotalCents(factsBefore.lines);
  let changed = false;

  const ordered = [...input.refunds].sort(
    (a, b) => a.created - b.created || a.id.localeCompare(b.id)
  );
  for (const r of ordered) {
    const status = mapRefundStatus(r.status);
    const res = await upsertStripeRefund(ctx.tx, {
      stripeRefundId: r.id,
      refundRowId: r.metadata?.refund_id || null,
      paymentId: payment.id,
      amountCents: r.amount,
      status,
      refundedAt: new Date(r.created * 1000),
    });
    if (!res.created && !res.statusChanged) continue;
    changed = true;

    if (res.created) {
      // Made in the Stripe Dashboard: suggest how much lowers the price, and ask staff.
      const credit = res.live
        ? suggestRefundCreditCents({
            refundCents: r.amount,
            paidBeforeCents: paidBefore,
            totalBeforeCents: totalBefore,
          })
        : 0;
      if (credit > 0) {
        await setRefundCredit(ctx.tx, { tripId: trip.id, refundId: res.id, creditCents: credit });
      }
      if (!res.live) await updateRefund(ctx.tx, res.id, { needsReview: false });
      await logEvent(ctx, {
        tripId: trip.id,
        type: EVENT_TYPES.REFUND_SYNCED,
        summary:
          `Refund made in the Stripe Dashboard: ${formatCents(r.amount)}` +
          (credit > 0 ? `, price lowered by ${formatCents(credit)} until staff decide` : ""),
        before: { totalCents: totalBefore, paidCents: paidBefore },
        after: { status, creditCents: credit, needsReview: res.live },
        data: { refundId: res.id, stripeRefundId: r.id, paymentId: payment.id },
      });
      if (res.live) {
        const context = await getPaymentTripContext(ctx.tx, trip.id);
        const refundId = res.id;
        ctx.after(() =>
          alertTeam({
            kind: "refund_review",
            subject: `Refund to classify: ${context?.tripRef ?? "a trip"} · ${context?.customer.name ?? "a guest"}`,
            heading: "A refund was made in the Stripe Dashboard",
            lines: [
              { label: "Trip", value: context?.tripRef ?? null },
              { label: "Guest", value: context?.customer.name ?? null },
              amountLine(r.amount),
              { label: "Suggested price reduction", value: formatCents(credit) },
            ],
            note: "Decide on the trip page whether this refund lowers the price.",
            link: adminTripUrl(trip.id),
            tripId: trip.id,
            dedupeKey: `team:refund_review:${refundId}`,
          })
        );
      }
      if (status === "SUCCEEDED") paidBefore -= r.amount;
      totalBefore -= credit;
      continue;
    }

    // A refund we knew about moved forward.
    if (!res.live) {
      const row = await getRefund(ctx.tx, res.id);
      if (row) {
        await refundFailed(
          ctx,
          trip.id,
          { ...row, status: res.previousStatus ?? row.status },
          `Stripe reports it ${status.toLowerCase()}`
        );
        // A refund that had succeeded and then failed puts the money back.
        if (res.previousStatus === "SUCCEEDED") paidBefore += r.amount;
      }
      continue;
    }
    if (status === "SUCCEEDED") {
      await logEvent(ctx, {
        tripId: trip.id,
        type: EVENT_TYPES.REFUND_SYNCED,
        summary: `Stripe refunded ${formatCents(r.amount)}`,
        before: { status: res.previousStatus },
        after: { status },
        data: { refundId: res.id, stripeRefundId: r.id, paymentId: payment.id },
      });
      paidBefore -= r.amount;
    }
  }
  if (!changed) return { fullyRefundedAndStillOn: false };

  const sessions = await cancelOpenCheckouts(ctx.tx, trip.id); // what's owed changed
  if (sessions.length > 0) ctx.after(() => expireCheckoutSessionsFlow(sessions));

  return { fullyRefundedAndStillOn: await alertIfFullyRefunded(ctx, trip, paidAtStart) };
};
