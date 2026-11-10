import { db } from "@/database/client";
import { systemActor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import type { OwnerPayoutSetup } from "../payout.types";
import { payoutSetupFrom } from "../domain/payout-approval";
import { getPayoutAccount } from "../queries/payouts.reads";
import { accountReady, bankLast4, retrieveAccount } from "../stripe-connect";
import { recordStripeAccountState } from "./record-stripe-account";

const ACTOR = systemActor("owner-payouts:stripe-account");

/**
 * Reads where the owner's Stripe setup stands and stores it: ready or not,
 * which bank, and direct deposit as their method once it's ready (unless
 * they chose Zelle). Their account is switched to manual payouts on the way,
 * so KOS releases the money after each trip.
 */
export async function syncStripeAccountFlow(ownerAccountId: string): Promise<OwnerPayoutSetup> {
  const owner = await getPayoutAccount(db, ownerAccountId);
  if (!owner) throw new AccessDenied("Owner not found", 404);
  if (!owner.stripeAccountId) return payoutSetupFrom(owner);
  const account = await retrieveAccount(owner.stripeAccountId);
  return runUseCase(
    recordStripeAccountState,
    {
      ownerAccountId,
      stripeAccountId: owner.stripeAccountId,
      ready: accountReady(account),
      bankLast4: bankLast4(account),
    },
    ACTOR
  );
}
