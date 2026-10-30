import { APIError } from "better-auth/api";

import { auth } from "@/shared/lib/auth/auth";
import { verifyPhoneSignUpProof } from "@/shared/lib/auth/phone-booking-proof";
import { UserFacingError } from "@/shared/lib/errors";
import { linkCustomer, signInVerifiedAccount, verifiedAccountFor } from "./phone-account.flow";

const EXPIRED = "That code has expired. Request a new one.";

/**
 * Create the account for a number verified moments ago (the proof
 * verifyPhoneCodeFlow returned), then sign it in. If an account verified the
 * number in the meantime, that account signs in instead.
 *
 * A proof signs up or signs in once: it's spent before anything else runs,
 * so one proof sent many times at once can't check a list of emails for an
 * existing account. A try that signs nobody in (an email that already has an
 * account) gives it back, so the person can fix the email and send again;
 * the caller limits how many tries one proof gets.
 */
export async function completePhoneSignUpFlow(i: {
  proof: string;
  profile: { firstName: string; lastName: string; email: string };
  requestHeaders: Headers;
}): Promise<void> {
  const proven = verifyPhoneSignUpProof(i.proof);
  if (!proven) throw new UserFacingError(EXPIRED);
  const { spent } = await auth.api.spendPhoneSignUpProof({ body: { proof: i.proof } });
  if (!spent) throw new UserFacingError(EXPIRED);

  try {
    const account = await verifiedAccountFor(proven.phone);
    if (account) {
      await signInVerifiedAccount(account.id, proven.phone, i.requestHeaders);
      return;
    }
    const { userId } = await auth.api.signUpPhoneBooking({
      body: { proof: i.proof, ...i.profile },
      headers: i.requestHeaders,
    });
    await linkCustomer(userId);
  } catch (error) {
    await giveBack(i.proof);
    if (error instanceof APIError && error.body?.message) {
      throw new UserFacingError(error.body.message);
    }
    throw error;
  }
}

/** Returns a spent proof for another try. Never hides the error that led here. */
async function giveBack(proof: string): Promise<void> {
  try {
    await auth.api.returnPhoneSignUpProof({ body: { proof } });
  } catch (error) {
    console.error("Giving back a phone sign-up proof failed:", error);
  }
}
