import type { UseCase } from "@/shared/lib/use-case";
import { payoutSetupFrom } from "../domain/payout-approval";
import { lockOwnerPayoutAccount, setOwnerPayoutColumns } from "../queries/payouts.writes";
import type { OwnerPayoutSetup } from "../payout.types";
import { directDepositStart } from "./payout-rules";

/**
 * Stores the owner's new Stripe account, unless one is already stored (two
 * clicks at once both create "the" account under one idempotency key; the
 * first one stored stays). Returns the account to use.
 */
export const attachStripeAccount: UseCase<
  { ownerAccountId: string; stripeAccountId: string },
  { stripeAccountId: string }
> = async (ctx, input) => {
  const owner = await lockOwnerPayoutAccount(ctx.tx, input.ownerAccountId);
  if (owner.stripeAccountId) return { stripeAccountId: owner.stripeAccountId };
  await setOwnerPayoutColumns(ctx.tx, owner.id, { stripeAccountId: input.stripeAccountId });
  return { stripeAccountId: input.stripeAccountId };
};

/**
 * Where the owner's Stripe setup stands, as Stripe reported it. A finished
 * setup becomes their payout method unless they chose one (Zelle stays Zelle).
 * Ignored when the stored account isn't the one read.
 */
export const recordStripeAccountState: UseCase<
  { ownerAccountId: string; stripeAccountId: string; ready: boolean; bankLast4: string | null },
  OwnerPayoutSetup
> = async (ctx, input) => {
  const owner = await lockOwnerPayoutAccount(ctx.tx, input.ownerAccountId);
  if (owner.stripeAccountId !== input.stripeAccountId) return payoutSetupFrom(owner);
  const payoutMethod = input.ready && !owner.payoutMethod ? "STRIPE" : owner.payoutMethod;
  const patch = {
    stripePayoutsEnabled: input.ready,
    stripeBankLast4: input.bankLast4,
    payoutMethod,
    ...directDepositStart(owner.payoutMethod, payoutMethod, ctx.now),
  };
  await setOwnerPayoutColumns(ctx.tx, owner.id, patch);
  return payoutSetupFrom({ ...owner, ...patch });
};
