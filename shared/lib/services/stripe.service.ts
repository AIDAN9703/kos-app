/**
 * Centralized Stripe service: the one Stripe client. Customers, checkouts
 * and refunds are made in features/payments/stripe/*.
 */

import Stripe from "stripe";
import config from "@/shared/lib/config";

const STRIPE_API_VERSION = "2025-07-30.basil" as const;

let stripeInstance: Stripe | null = null;

/**
 * Get the Stripe client instance (singleton, config-based)
 */
export function getStripe(): Stripe {
  if (!stripeInstance) {
    // A live key on a preview or test deployment would charge real cards
    // from a build nobody meant for customers. Refuse rather than guess.
    if (!config.stripeLive && /^(sk|rk)_live_/.test(config.stripeSecretKey ?? "")) {
      throw new Error("A live Stripe key is configured on a non-production deployment");
    }
    stripeInstance = new Stripe(config.stripeSecretKey, {
      apiVersion: STRIPE_API_VERSION,
    });
  }
  return stripeInstance;
}
