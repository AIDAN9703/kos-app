import { db } from "@/database/client";
import { UserFacingError } from "@/shared/lib/errors";
import { getPayoutAccount } from "../queries/payouts.reads";
import { stripeDashboardLink } from "../stripe-connect";

/**
 * A sign-in link to the owner's own Stripe dashboard (payout schedule, bank,
 * tax forms). Doors can't reach Stripe themselves, so the owner portal's
 * "Stripe dashboard" button comes through here.
 */
export async function openStripeDashboardFlow(ownerAccountId: string): Promise<string> {
  const owner = await getPayoutAccount(db, ownerAccountId);
  if (!owner?.stripeAccountId) throw new UserFacingError("Direct deposit isn't set up yet.");
  return stripeDashboardLink(owner.stripeAccountId);
}
