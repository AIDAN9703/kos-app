import { APIError } from "better-auth/api";

import { auth } from "@/shared/lib/auth/auth";
import { verifyPhoneSignUpProof } from "@/shared/lib/auth/phone-booking-proof";
import { UserFacingError } from "@/shared/lib/errors";
import { linkCustomer, signInVerifiedAccount, verifiedAccountFor } from "./phone-account.flow";

/**
 * Create the account for a number verified moments ago (the proof
 * verifyPhoneCodeFlow returned), then sign it in. If an account verified the
 * number in the meantime, that account signs in instead.
 */
export async function completePhoneSignUpFlow(i: {
  proof: string;
  profile: { firstName: string; lastName: string; email: string };
  requestHeaders: Headers;
}): Promise<void> {
  const proven = verifyPhoneSignUpProof(i.proof);
  if (!proven) throw new UserFacingError("That code has expired. Request a new one.");
  const account = await verifiedAccountFor(proven.phone);
  if (account) {
    await signInVerifiedAccount(account.id, proven.phone, i.requestHeaders);
    return;
  }

  try {
    const { userId } = await auth.api.signUpPhoneBooking({
      body: { proof: i.proof, ...i.profile },
      headers: i.requestHeaders,
    });
    await linkCustomer(userId);
  } catch (error) {
    if (error instanceof APIError && error.body?.message) {
      throw new UserFacingError(error.body.message);
    }
    throw error;
  }
}
