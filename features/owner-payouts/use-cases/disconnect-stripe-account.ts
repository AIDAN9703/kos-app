import type { UseCase } from "@/shared/lib/use-case";
import { findOwnerByStripeAccount } from "../queries/payouts.reads";
import { lockOwnerPayoutAccount, setOwnerPayoutColumns } from "../queries/payouts.writes";

/**
 * account.application.deauthorized: KOS can't pay into their Stripe account
 * any more, so direct deposit stops. Anything still held there shows on the
 * daily run's list for the team.
 */
export const disconnectStripeAccount: UseCase<{ stripeAccountId: string }, void> = async (
  ctx,
  input
) => {
  const found = await findOwnerByStripeAccount(ctx.tx, input.stripeAccountId);
  if (!found) {
    console.warn(`[Connect] ${input.stripeAccountId} isn't an owner's account; ignored`);
    return;
  }
  const owner = await lockOwnerPayoutAccount(ctx.tx, found.id);
  if (owner.stripeAccountId !== input.stripeAccountId || !owner.stripePayoutsEnabled) return;
  await setOwnerPayoutColumns(ctx.tx, owner.id, { stripePayoutsEnabled: false });
};
