import type Stripe from "stripe";
import { getStripe } from "@/shared/lib/services/stripe.service";
import { chargeFacts, type ChargeFacts } from "./facts";

/** The intent's charge, fee and method, for the daily reconcile's backfill (4.10). */
export async function retrieveChargeFacts(paymentIntentId: string): Promise<ChargeFacts> {
  const intent = await getStripe().paymentIntents.retrieve(paymentIntentId, {
    expand: ["latest_charge.balance_transaction"],
  });
  return chargeFacts(intent);
}

export async function retrieveDispute(stripeDisputeId: string): Promise<Stripe.Dispute> {
  return getStripe().disputes.retrieve(stripeDisputeId);
}

/** Every dispute Stripe has on the intent (a `legacy:` placeholder is matched against them). */
export async function listDisputesForIntent(paymentIntentId: string): Promise<Stripe.Dispute[]> {
  return getStripe()
    .disputes.list({ payment_intent: paymentIntentId, limit: 100 })
    .autoPagingToArray({ limit: 1000 });
}
