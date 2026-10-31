import { updateStripeCustomerEmail } from "@/features/payments/stripe/customer";

/** What a Stripe failure was, without its message: Stripe's message can quote the address. */
function failureWords(error: unknown): string {
  const e = (error ?? {}) as { type?: unknown; code?: unknown; statusCode?: unknown };
  const parts = [e.type, e.code, e.statusCode].filter(
    (p) => typeof p === "string" || typeof p === "number"
  );
  return parts.length > 0 ? parts.join(" ") : error instanceof Error ? error.name : "unknown";
}

/**
 * For ctx.after: puts a customer's new email on their Stripe customer
 * (linkCustomerToUser, when the customer's email followed their login's).
 * Never throws. A failure is logged with the ids, never the address.
 */
export async function updateStripeCustomerEmailFlow(i: {
  customerId: string;
  stripeCustomerId: string;
  email: string;
}): Promise<void> {
  try {
    await updateStripeCustomerEmail(i.stripeCustomerId, i.email);
  } catch (error) {
    console.error(
      `[Stripe] Updating the email of Stripe customer ${i.stripeCustomerId} (customer ${i.customerId}) failed: ${failureWords(error)}`
    );
  }
}
