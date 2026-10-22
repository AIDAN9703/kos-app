import { expireSessions } from "@/features/payments/stripe/checkout";

/**
 * For ctx.after: expires Stripe sessions whose payment rows were just
 * cancelled, so nobody pays a price that changed. A session the guest already
 * completed is left alone (its payment is being recorded). Never throws.
 */
export async function expireCheckoutSessionsFlow(sessionIds: string[]): Promise<void> {
  if (sessionIds.length === 0) return;
  try {
    await expireSessions(sessionIds);
  } catch (error) {
    console.error("[Checkout] Expiring sessions failed:", error);
  }
}
