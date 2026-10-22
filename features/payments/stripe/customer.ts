import { getStripe } from "@/shared/lib/services/stripe.service";

/**
 * The customer's Stripe customer id, created once when they have none. It is
 * never adopted from an existing Stripe customer with the same email: anyone
 * could type someone else's email. The idempotency key makes two checkouts
 * started at once get the same customer.
 */
export async function ensureStripeCustomer(c: {
  customerId: string;
  email: string | null;
  name: string;
  stripeCustomerId: string | null;
}): Promise<string> {
  if (c.stripeCustomerId) return c.stripeCustomerId;
  const customer = await getStripe().customers.create(
    {
      ...(c.email ? { email: c.email } : {}),
      name: c.name,
      metadata: { customer_id: c.customerId },
    },
    { idempotencyKey: `customer-${c.customerId}` }
  );
  return customer.id;
}
