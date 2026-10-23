import { createPhoneSignUpProof } from "@/shared/lib/auth/phone-booking-proof";
import { UserFacingError } from "@/shared/lib/errors";
import { checkVerification } from "@/shared/lib/services/twilio.service";
import { signInVerifiedAccount, verifiedAccountFor } from "./phone-account.flow";

/** What a right code leads to: signed in, or the proof the sign-up step needs. */
export type PhoneCodeResult = { signedIn: true } | { signedIn: false; signUpProof: string };

/**
 * Check a texted sign-in code with Twilio Verify, which approves each code
 * once, so it is checked here and nowhere else. A number with an account
 * signs in; a new number gets the short-lived proof completePhoneSignUpFlow
 * needs. The caller throttles first, against guessing, and passes the
 * request's headers for Better Auth's session cookie.
 */
export async function verifyPhoneCodeFlow(i: {
  phone: string;
  code: string;
  requestHeaders: Headers;
}): Promise<PhoneCodeResult> {
  const check = await checkVerification(i.phone, i.code);
  if (!check.success) throw new UserFacingError(check.error || "Invalid verification code");

  const account = await verifiedAccountFor(i.phone);
  if (account) {
    await signInVerifiedAccount(account.id, i.phone, i.requestHeaders);
    return { signedIn: true };
  }
  return { signedIn: false, signUpProof: createPhoneSignUpProof(i.phone) };
}
