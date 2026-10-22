import { InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import * as customerWrites from "../queries/customers.writes";

/**
 * Stores the Stripe customer id, only when the customer has none yet: the
 * first one created stays (ensureStripeCustomerFlow creates it once).
 */
export const setStripeCustomerId: UseCase<
  { customerId: string; stripeCustomerId: string },
  void
> = async (ctx, input) => {
  const stripeCustomerId = input.stripeCustomerId.trim();
  if (!stripeCustomerId.startsWith("cus_")) {
    throw new InvalidFields({ stripeCustomerId: ["That isn't a Stripe customer id."] });
  }
  const customer = await customerWrites.lockCustomer(ctx.tx, input.customerId);
  if (customer.stripeCustomerId !== null) return;
  await customerWrites.updateCustomer(ctx.tx, customer.id, {
    stripeCustomerId,
    updatedAt: ctx.now,
  });
};
