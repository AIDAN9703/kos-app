"use client";

import { authClient } from "@/shared/lib/auth/auth-client";
import type { SignInData, SignUpData } from "@/features/_validation/validations";
import type { ActionResponse } from "@/shared/lib/types/types";
import { authErrorMessage } from "../auth-errors";
import { afterSignInHref, withCallback } from "./safe-redirect";

/**
 * Email sign-in, sign-up and Google, called from the browser so every attempt
 * goes through Better Auth's endpoint and its shared rate limit.
 */

/** A password sign-in. */
export async function signInWithEmail(
  data: SignInData
): Promise<ActionResponse<{ message: string }>> {
  const { error } = await authClient.signIn.email({
    email: data.email.trim().toLowerCase(),
    password: data.password,
  });
  if (error) return { success: false, error: authErrorMessage(error, "Couldn't sign you in.") };
  return { success: true, data: { message: "You're signed in." } };
}

/**
 * A password sign-up. The person is signed in straight away (autoSignIn),
 * with the email not yet confirmed: the form then shows the code step that
 * confirms it (VerifyEmailStep). No link is emailed.
 */
export async function signUpWithEmail(
  data: SignUpData
): Promise<ActionResponse<{ message: string }>> {
  const firstName = data.firstName.trim();
  const lastName = data.lastName.trim();
  const { error } = await authClient.signUp.email({
    email: data.email.trim().toLowerCase(),
    password: data.password,
    name: `${firstName} ${lastName}`.trim(),
    firstName,
    lastName,
    phoneNumber: data.phoneNumber || undefined,
  });
  if (error)
    return { success: false, error: authErrorMessage(error, "Couldn't create your account.") };
  return {
    success: true,
    data: { message: "Account created." },
  };
}

/**
 * Full-page redirect to Google; comes back through /after-sign-in to the
 * page asked for (`callbackUrl`, same site only), else the person's own
 * area. The page asked for rides in the query, encoded: Better Auth refuses
 * a callback whose path holds an encoded slash.
 */
export async function continueWithGoogle(callbackUrl?: string | null): Promise<void> {
  await authClient.signIn.social({
    provider: "google",
    callbackURL: afterSignInHref(callbackUrl),
    // Better Auth appends ?error=<code> when Google sign-in fails.
    errorCallbackURL: withCallback("/sign-in", callbackUrl),
  });
}
