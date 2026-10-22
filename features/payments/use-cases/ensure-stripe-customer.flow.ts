import { db } from "@/database/client";
import { setStripeCustomerId } from "@/features/customers/use-cases/set-stripe-customer-id";
import { getCustomer } from "@/features/customers/queries/customers.reads";
import { getPaymentTripContext } from "@/features/payments/queries/payments.reads";
import { ensureStripeCustomer } from "@/features/payments/stripe/customer";
import { systemActor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";

/**
 * The customer's Stripe customer id: the stored one, or one made at Stripe
 * and then stored (setStripeCustomerId, only when still empty) in its own
 * transaction. If two checkouts raced, the stored one wins.
 */
export async function ensureStripeCustomerFlow(
  i: { tripId: string } | { customerId: string }
): Promise<string> {
  const customer =
    "tripId" in i
      ? (await getPaymentTripContext(db, i.tripId))?.customer
      : await getCustomer(db, i.customerId);
  if (!customer) throw new AccessDenied("That trip wasn't found.", 404);
  if (customer.stripeCustomerId) return customer.stripeCustomerId;

  const created = await ensureStripeCustomer({
    customerId: customer.id,
    email: customer.email,
    name: customer.name,
    stripeCustomerId: null,
  });
  await runUseCase(
    setStripeCustomerId,
    { customerId: customer.id, stripeCustomerId: created },
    systemActor("stripe-customer")
  );
  return (await getCustomer(db, customer.id))?.stripeCustomerId ?? created;
}
