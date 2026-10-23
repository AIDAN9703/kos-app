"use client";

import { authClient } from "@/shared/lib/auth/auth-client";

/**
 * Codes by email, from the browser (Better Auth's emailOTP, rate-limited on
 * its endpoints): a 6-digit code to sign in (an account is made for a new
 * email, already verified), or to prove the email of the account that's
 * signed in. Each returns null on success, else what to tell the person.
 */

type AuthError = { code?: string; message?: string; status: number };

function codeErrorMessage(error: AuthError, fallback: string): string {
  if (error.status === 429)
    return "Too many tries. Please wait a few minutes, then ask for a new code.";
  switch (error.code) {
    case "INVALID_OTP":
      return "That code isn't right. Check the email and try again.";
    case "OTP_EXPIRED":
      return "That code has expired. Ask for a new one.";
    case "TOO_MANY_ATTEMPTS":
      return "Too many wrong codes. Ask for a new one.";
    case "INVALID_EMAIL":
      return "That email doesn't look right.";
    case "BANNED_USER":
      return "This account is suspended. Contact us if you think that's a mistake.";
    default:
      return error.message || fallback;
  }
}

/** Emails a sign-in code. Sent even for a new email: signing in makes the account. */
export async function sendSignInCode(email: string): Promise<string | null> {
  const { error } = await authClient.emailOtp.sendVerificationOtp({
    email: email.trim().toLowerCase(),
    type: "sign-in",
  });
  return error ? codeErrorMessage(error, "We couldn't send a code. Please try again.") : null;
}

/** Signs in with the code from the email. */
export async function signInWithCode(email: string, code: string): Promise<string | null> {
  const { error } = await authClient.signIn.emailOtp({
    email: email.trim().toLowerCase(),
    otp: code.trim(),
  });
  return error ? codeErrorMessage(error, "We couldn't sign you in. Please try again.") : null;
}

/** Emails a code that proves the signed-in account's email. */
export async function sendVerifyCode(email: string): Promise<string | null> {
  const { error } = await authClient.emailOtp.sendVerificationOtp({
    email: email.trim().toLowerCase(),
    type: "email-verification",
  });
  return error ? codeErrorMessage(error, "We couldn't send a code. Please try again.") : null;
}

/** Marks the email verified with the code from it. */
export async function verifyEmailWithCode(email: string, code: string): Promise<string | null> {
  const { error } = await authClient.emailOtp.verifyEmail({
    email: email.trim().toLowerCase(),
    otp: code.trim(),
  });
  return error ? codeErrorMessage(error, "We couldn't check that code. Please try again.") : null;
}
