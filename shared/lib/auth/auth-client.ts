"use client";

import { createAuthClient } from "better-auth/react";
import {
  adminClient,
  customSessionClient,
  emailOTPClient,
  inferAdditionalFields,
  lastLoginMethodClient,
  twoFactorClient,
} from "better-auth/client/plugins";

import type { auth } from "./auth";
import { ac, roles } from "./permissions";

/**
 * Browser side of auth: sign in/up/out, Google, a code by email
 * (authClient.emailOtp.sendVerificationOtp + authClient.signIn.emailOtp),
 * linking sign-in methods, password reset, two-factor (authClient.twoFactor),
 * and useSession(). Talks to /api/auth on this site.
 *
 * Two-factor has no redirect here: a password sign-in of an enrolled account
 * resolves with `data.twoFactorRedirect`, and the sign-in form asks for the
 * code itself (authClient.twoFactor.verifyTotp / verifyBackupCode).
 */
export const authClient = createAuthClient({
  plugins: [
    adminClient({ ac, roles }),
    inferAdditionalFields<typeof auth>(),
    customSessionClient<typeof auth>(),
    lastLoginMethodClient(),
    emailOTPClient(),
    twoFactorClient(),
  ],
});

export const { useSession } = authClient;

/** Sign out, then reload on the home page so server-rendered UI resets too. */
export async function signOutAndGoHome(): Promise<void> {
  await authClient.signOut();
  window.location.assign("/");
}
