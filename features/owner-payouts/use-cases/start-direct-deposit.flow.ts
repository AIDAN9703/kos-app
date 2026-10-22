import { db } from "@/database/client";
import { systemActor } from "@/shared/lib/auth/actor";
import { AccessDenied, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { getPayoutAccount } from "../queries/payouts.reads";
import { createConnectedAccount, stripeOnboardingLink } from "../stripe-connect";
import { attachStripeAccount } from "./record-stripe-account";

const ACTOR = systemActor("owner-payouts:direct-deposit");

/** Where Stripe sends the owner back to. */
const RETURN_PATH = "/owner/earnings";

/**
 * Starts or continues direct deposit setup. The owner's Stripe account is
 * created the first time (then stored), and the result is the one-time
 * Stripe page where they enter their details and bank. The door checks the
 * person is one of the account's Owners.
 */
export async function startDirectDepositFlow(
  ownerAccountId: string,
  email: string
): Promise<string> {
  const owner = await getPayoutAccount(db, ownerAccountId);
  if (!owner) throw new AccessDenied("Owner not found", 404);
  if (owner.isHouse) throw new UserFacingError("KOS Yachts' own account isn't paid out.");
  let stripeAccountId = owner.stripeAccountId;
  if (!stripeAccountId) {
    const created = await createConnectedAccount({
      ownerAccountId,
      email: owner.contactEmail ?? email,
      business: owner.kind === "BUSINESS",
    });
    ({ stripeAccountId } = await runUseCase(
      attachStripeAccount,
      { ownerAccountId, stripeAccountId: created },
      ACTOR
    ));
  }
  return stripeOnboardingLink(stripeAccountId, RETURN_PATH);
}
