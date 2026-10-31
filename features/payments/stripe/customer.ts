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

/**
 * Puts a new email on the Stripe customer, so Stripe's receipts and the
 * billing portal match the customer record (after it followed their login's).
 */
export async function updateStripeCustomerEmail(
  stripeCustomerId: string,
  email: string
): Promise<void> {
  await getStripe().customers.update(stripeCustomerId, { email });
}

/**
 * A Stripe billing portal session for this Stripe customer (their card
 * payments and saved cards), as its URL. Stripe sends them back to `returnUrl`.
 */
export async function billingPortalUrl(
  stripeCustomerId: string,
  returnUrl: string
): Promise<string> {
  const portal = await getStripe().billingPortal.sessions.create({
    customer: stripeCustomerId,
    return_url: returnUrl,
  });
  return portal.url;
}
