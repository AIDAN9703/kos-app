import { UserFacingError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { lockOwnerPayoutAccount, setOwnerPayoutColumns } from "../queries/payouts.writes";
import { recordPayoutDetailsChange } from "./payout-details-changed";
import { directDepositStart, requireOwnerMoneyAccess } from "./payout-rules";

/**
 * Direct deposit through Stripe, or Zelle. Each needs its setup first.
 * Switching to direct deposit starts it now: the daily run only sends KOS's
 * own money for trips that end after that. A switch is logged, and the team
 * told when the owner made it (recordPayoutDetailsChange).
 */
export const choosePayoutMethod: UseCase<
  { ownerAccountId: string; method: "STRIPE" | "ZELLE" },
  void
> = async (ctx, input) => {
  requireOwnerMoneyAccess(ctx.actor, input.ownerAccountId);
  const owner = await lockOwnerPayoutAccount(ctx.tx, input.ownerAccountId);
  if (input.method === "STRIPE" && !(owner.stripeAccountId && owner.stripePayoutsEnabled)) {
    throw new UserFacingError("Finish setting up direct deposit first.");
  }
  if (input.method === "ZELLE" && !owner.zelleContact) {
    throw new UserFacingError("Add the email or phone your Zelle uses first.");
  }
  if (owner.payoutMethod === input.method) return;
  await setOwnerPayoutColumns(ctx.tx, owner.id, {
    payoutMethod: input.method,
    ...directDepositStart(owner.payoutMethod, input.method, ctx.now),
  });
  await recordPayoutDetailsChange(ctx, {
    ownerAccountId: owner.id,
    before: { zelleContact: owner.zelleContact, payoutMethod: owner.payoutMethod },
    after: { zelleContact: owner.zelleContact, payoutMethod: input.method },
  });
};
