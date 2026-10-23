import { db } from "@/database/client";
import { findCustomerByUser } from "@/features/customers/queries/customers.reads";
import { billingPortalUrl } from "@/features/payments/stripe/customer";
import { UserFacingError } from "@/shared/lib/errors";
import { getBaseUrl } from "@/shared/lib/utils/base-url";

/**
 * A Stripe billing portal session for the person's card payments and saved
 * cards, as its URL. Only for someone who has paid by card: the Stripe
 * customer is the one their checkouts used (customer.stripe_customer_id).
 * Doors can't reach Stripe themselves, so the profile's billing portal button
 * comes through here.
 */
export async function openBillingPortalFlow(userId: string): Promise<string> {
  const customer = await findCustomerByUser(db, userId);
  if (!customer?.stripeCustomerId) {
    throw new UserFacingError(
      "You haven't paid by card yet. Every receipt is also emailed to you.",
      404
    );
  }
  return billingPortalUrl(customer.stripeCustomerId, `${getBaseUrl()}/profile/trips`);
}
