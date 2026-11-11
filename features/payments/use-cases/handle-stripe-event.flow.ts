import type Stripe from "stripe";
import {
  disconnectStripeAccount,
  handleBankPayoutFailed,
  syncByStripeAccountFlow,
} from "@/features/owner-payouts/use-cases";
import {
  claimStripeEvent,
  markStripeEventFailed,
  markStripeEventProcessed,
} from "@/features/payments/queries/stripe-events.writes";
import type { StripeActor } from "@/shared/lib/auth/actor";
import { ConflictError } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { checkoutPaymentFailed } from "./checkout-payment-failed";
import { expireCheckout } from "./expire-checkout";
import { fulfillCheckoutFlow } from "./fulfill-checkout.flow";
import { syncDispute } from "./sync-dispute";
import { syncRefundsFlow } from "./sync-refunds.flow";

function intentIdOf(value: string | { id: string } | null | undefined): string | null {
  if (value == null) return null;
  return typeof value === "string" ? value : value.id;
}

/**
 * Claims stripe_event, dispatches (4.9), then marks it processed or failed. Throws so Stripe
 * retries: when the handler fails, or another delivery of the same event is
 * still being handled. The claim and the marks are their own short
 * transactions; each handler runs its own.
 */
export async function handleStripeEventFlow(event: Stripe.Event): Promise<void> {
  const claim = await inTransaction((tx) => claimStripeEvent(tx, event));
  if (claim === "already_processed") return;
  if (claim === "in_progress") throw new ConflictError("This event is already being processed.");

  try {
    await dispatch(event);
    await inTransaction((tx) => markStripeEventProcessed(tx, event.id));
  } catch (error) {
    await inTransaction((tx) => markStripeEventFailed(tx, event.id, error)).catch((e) =>
      console.error(`[Webhook] Recording the failure of ${event.id} failed:`, e)
    );
    throw error;
  }
}

async function dispatch(event: Stripe.Event): Promise<void> {
  const actor: StripeActor = { kind: "STRIPE", eventId: event.id };
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await fulfillCheckoutFlow(event.data.object, "webhook");
      return;
    case "checkout.session.async_payment_failed":
      await runUseCase(checkoutPaymentFailed, { sessionId: event.data.object.id }, actor);
      return;
    case "checkout.session.expired":
      await runUseCase(expireCheckout, { sessionId: event.data.object.id }, actor);
      return;
    case "charge.refunded":
    case "refund.created":
    case "refund.updated":
    case "refund.failed": {
      const intent = intentIdOf(event.data.object.payment_intent);
      if (intent) await syncRefundsFlow(intent);
      else console.warn(`[Webhook] ${event.type} ${event.id} has no payment intent`);
      return;
    }
    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed":
      await runUseCase(syncDispute, { dispute: event.data.object }, actor);
      return;
    // Owners' connected accounts (Stripe Connect): direct deposit setup and bank deposits.
    case "account.updated":
      await syncByStripeAccountFlow(event.data.object.id);
      return;
    case "account.application.deauthorized":
      if (event.account) {
        await runUseCase(disconnectStripeAccount, { stripeAccountId: event.account }, actor);
      }
      return;
    case "payout.failed":
      if (event.account) {
        await runUseCase(
          handleBankPayoutFailed,
          { stripeAccountId: event.account, payout: event.data.object },
          actor
        );
      }
      return;
    default:
      console.info(`[Webhook] Unhandled event type: ${event.type}`);
  }
}
