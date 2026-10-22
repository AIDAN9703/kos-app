import { db } from "@/database/client";
import type { JobResult } from "@/features/jobs/job.types";
import {
  getPayment,
  getRefund,
  listReconcileWork,
} from "@/features/payments/queries/payments.reads";
import {
  retrieveChargeFacts,
  listDisputesForIntent,
  retrieveDispute,
} from "@/features/payments/stripe/intents";
import { createStripeRefund, listStripeRefunds } from "@/features/payments/stripe/refunds";
import { cronActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { applyRefundList } from "./apply-refund-list";
import { enrichStripePayment } from "./enrich-stripe-payment";
import { fulfillCheckoutFlow } from "./fulfill-checkout.flow";
import { recordRefundResult } from "./record-refund-result";
import { syncDispute } from "./sync-dispute";

const ACTOR = cronActor("stripe-reconcile");

/**
 * Job stripe-reconcile (4.10): catches up on what webhooks and the return page missed.
 * - backfills charge, fee and method type, and corrects the method, on
 *   succeeded Stripe payments
 * - re-reads bank debits still clearing after 7 days (the same fulfill path)
 * - retries PENDING refunds that never reached Stripe, with the same key
 * - matches `legacy:` disputes to Stripe's, and refreshes open ones
 * Stuck owner transfers are the owner-payouts job's (runDailyPayoutsFlow).
 * Every item runs on its own: one failing never stops the rest.
 */
export async function reconcileStripeFlow(now: Date): Promise<JobResult> {
  const work = await listReconcileWork(db, now);
  const counts = {
    feesFilled: 0,
    processingRechecked: 0,
    refundsRetried: 0,
    legacyDisputesSynced: 0,
    openDisputesSynced: 0,
    failed: 0,
  };
  const notes: string[] = [];
  const attempt = async (what: string, run: () => Promise<boolean>, key: keyof typeof counts) => {
    try {
      if (await run()) counts[key] += 1;
    } catch (error) {
      counts.failed += 1;
      notes.push(`${what}: ${error instanceof Error ? error.message : String(error)}`);
      console.error(`[stripe-reconcile] ${what}:`, error);
    }
  };

  for (const paymentId of work.missingFees) {
    await attempt(
      `payment ${paymentId}`,
      async () => {
        const payment = await getPayment(db, paymentId);
        if (!payment?.stripePaymentIntentId) return false;
        const facts = await retrieveChargeFacts(payment.stripePaymentIntentId);
        const { changed } = await runUseCase(
          enrichStripePayment,
          {
            paymentId,
            stripeChargeId: facts.chargeId,
            stripeFeeCents: facts.stripeFeeCents,
            stripeMethodType: facts.stripeMethodType,
            method: facts.method,
          },
          ACTOR,
          { now }
        );
        return changed;
      },
      "feesFilled"
    );
  }

  for (const paymentId of work.staleProcessing) {
    await attempt(
      `payment ${paymentId}`,
      async () => {
        const payment = await getPayment(db, paymentId);
        if (!payment?.stripeCheckoutSessionId) return false;
        const outcome = await fulfillCheckoutFlow(payment.stripeCheckoutSessionId, "sweeper");
        return outcome.kind === "recorded" || outcome.kind === "failed";
      },
      "processingRechecked"
    );
  }

  for (const refundId of work.pendingRefunds) {
    await attempt(
      `refund ${refundId}`,
      async () => {
        const refund = await getRefund(db, refundId);
        const payment = refund ? await getPayment(db, refund.paymentId) : null;
        if (!refund || !payment?.stripePaymentIntentId) return false;
        // Stripe may have made it after all (an answer lost on the way back): idempotency
        // keys only last 24 hours, so look before asking again.
        const made = await listStripeRefunds(payment.stripePaymentIntentId);
        if (made.some((r) => r.metadata?.refund_id === refund.id)) {
          await runUseCase(
            applyRefundList,
            { paymentIntentId: payment.stripePaymentIntentId, refunds: made },
            ACTOR,
            { now }
          );
          return true;
        }
        const result = await createStripeRefund({
          refundId: refund.id,
          tripId: payment.tripId,
          paymentIntentId: payment.stripePaymentIntentId,
          amountCents: refund.amountCents,
        });
        await runUseCase(recordRefundResult, { refundId: refund.id, result }, ACTOR, { now });
        return true;
      },
      "refundsRetried"
    );
  }

  for (const intentId of work.legacyDisputes) {
    await attempt(
      `disputes on ${intentId}`,
      async () => {
        const disputes = await listDisputesForIntent(intentId);
        for (const dispute of disputes) await runUseCase(syncDispute, { dispute }, ACTOR, { now });
        return disputes.length > 0;
      },
      "legacyDisputesSynced"
    );
  }

  for (const stripeDisputeId of work.openDisputes) {
    await attempt(
      `dispute ${stripeDisputeId}`,
      async () => {
        const dispute = await retrieveDispute(stripeDisputeId);
        await runUseCase(syncDispute, { dispute }, ACTOR, { now });
        return true;
      },
      "openDisputesSynced"
    );
  }

  return { ok: counts.failed === 0, counts, ...(notes.length > 0 ? { notes } : {}) };
}
