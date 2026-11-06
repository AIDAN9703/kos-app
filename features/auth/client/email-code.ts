"use client";

import { authClient } from "@/shared/lib/auth/auth-client";
import { DEACTIVATED_CODE, DEACTIVATED_MESSAGE } from "../deactivated";

/**
 * Codes by email, from the browser (Better Auth's emailOTP, rate-limited on
 * its endpoints): a 6-digit code to sign in (an account is made for a new
 * email, already verified), to prove the email of the account that's signed
 * in, or to change it. Each returns null on success, else what to tell the
 * person.
 */

type AuthError = { code?: string; message?: string; status: number };

/** What to tell the person for a code's error, by its code (exported for its test). */
export function codeErrorMessage(error: AuthError, fallback: string): string {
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
    case DEACTIVATED_CODE:
      return DEACTIVATED_MESSAGE;
    default:
      return error.message || fallback;
  }
}

/** The email change's answers, then the code's. */
function emailChangeErrorMessage(error: AuthError, fallback: string): string {
  // Signed out meanwhile, or (should Better Auth start asking) a session too old for it.
  if (
    error.status === 401 ||
    error.code === "SESSION_NOT_FRESH" ||
    error.code === "SESSION_EXPIRED"
  ) {
    return "For your safety, sign in again to change your email.";
  }
  // Better Auth answers these with a message and no code.
  if (error.message === "Email is the same") return "That's already your email.";
  if (error.message === "Email already in use") {
    return "That email is already used by another account. Use a different one.";
  }
  return codeErrorMessage(error, fallback);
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

/** Where the email change stands after asking for it. */
export type EmailChangeAsked =
  | { error: string }
  /** A confirmed account: a code went to its current address first. */
  | { error: null; next: "current" }
  /** A code went to the new address (unless an account already has it: Better Auth answers the same). */
  | { error: null; next: "new" };

/**
 * Asks to change the signed-in account's email to `newEmail`. A confirmed
 * account is first emailed a code at its current address
 * (`currentEmailCode` empty); asking again with that code sends the new
 * address its code. An unconfirmed account goes straight to the new address.
 */
export async function requestEmailChangeCode(
  newEmail: string,
  currentEmailCode = ""
): Promise<EmailChangeAsked> {
  const { data, error } = await authClient.emailOtp.requestEmailChange({
    newEmail: newEmail.trim().toLowerCase(),
    ...(currentEmailCode ? { otp: currentEmailCode.trim() } : {}),
  });
  if (error) {
    return { error: emailChangeErrorMessage(error, "We couldn't send a code. Please try again.") };
  }
  // The server's before hook adds this when the code went to the current address.
  const toCurrent = (data as { currentEmailCodeSent?: unknown } | null)?.currentEmailCodeSent;
  return { error: null, next: toCurrent === true ? "current" : "new" };
}

/** Changes the email to `newEmail` with the code sent to it. */
export async function changeEmailWithCode(newEmail: string, code: string): Promise<string | null> {
  const { error } = await authClient.emailOtp.changeEmail({
    newEmail: newEmail.trim().toLowerCase(),
    otp: code.trim(),
  });
  return error
    ? emailChangeErrorMessage(error, "We couldn't change your email. Please try again.")
    : null;
}
