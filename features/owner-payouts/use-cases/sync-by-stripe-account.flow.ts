import { db } from "@/database/client";
import { findOwnerByStripeAccount } from "../queries/payouts.reads";
import { syncStripeAccountFlow } from "./sync-stripe-account.flow";

/** account.updated: re-reads the owner's setup from Stripe. An account that isn't an owner's is ignored. */
export async function syncByStripeAccountFlow(stripeAccountId: string): Promise<void> {
  const owner = await findOwnerByStripeAccount(db, stripeAccountId);
  if (!owner) {
    console.warn(`[Connect] ${stripeAccountId} isn't an owner's account; ignored`);
    return;
  }
  await syncStripeAccountFlow(owner.id);
}
