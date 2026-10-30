import type { UseCase } from "@/shared/lib/use-case";
import { lockOwnerPayoutAccount, setOwnerPayoutColumns } from "../queries/payouts.writes";
import { recordPayoutDetailsChange } from "./payout-details-changed";
import { directDepositStart, requireOwnerMoneyAccess } from "./payout-rules";

/**
 * The email or phone the owner's Zelle uses. With one, Zelle becomes how they're
 * paid unless they already chose; without one, Zelle can't be, so they fall
 * back to direct deposit when it's ready, else to nothing chosen. A change is
 * logged, and the team told when the owner made it (recordPayoutDetailsChange).
 */
export const saveZelle: UseCase<
  { ownerAccountId: string; zelleContact: string | null },
  void
> = async (ctx, input) => {
  requireOwnerMoneyAccess(ctx.actor, input.ownerAccountId);
  const owner = await lockOwnerPayoutAccount(ctx.tx, input.ownerAccountId);
  const zelleContact = input.zelleContact?.trim() || null;
  const stripeReady = Boolean(owner.stripeAccountId) && owner.stripePayoutsEnabled;
  const payoutMethod = zelleContact
    ? (owner.payoutMethod ?? "ZELLE")
    : owner.payoutMethod === "ZELLE"
      ? stripeReady
        ? "STRIPE"
        : null
      : owner.payoutMethod;
  await setOwnerPayoutColumns(ctx.tx, owner.id, {
    zelleContact,
    payoutMethod,
    ...directDepositStart(owner.payoutMethod, payoutMethod, ctx.now),
  });
  await recordPayoutDetailsChange(ctx, {
    ownerAccountId: owner.id,
    before: { zelleContact: owner.zelleContact, payoutMethod: owner.payoutMethod },
    after: { zelleContact, payoutMethod },
  });
};
