"use client";

import { createAuthClient } from "better-auth/react";
import {
  customSessionClient,
  emailOTPClient,
  inferAdditionalFields,
  lastLoginMethodClient,
} from "better-auth/client/plugins";

import type { auth } from "./auth";

/**
 * Browser side of auth: sign in/up/out, Google, a code by email
 * (authClient.emailOtp.sendVerificationOtp + authClient.signIn.emailOtp),
 * linking sign-in methods, password reset, and useSession(). Talks to
 * /api/auth on this site.
 *
 * No admin plugin client: Better Auth's /admin/* endpoints are off over HTTP
 * (auth.ts disabledPaths); staff changes go through the app's own actions.
 */
export const authClient = createAuthClient({
  plugins: [
    inferAdditionalFields<typeof auth>(),
    customSessionClient<typeof auth>(),
    lastLoginMethodClient(),
    emailOTPClient(),
  ],
});

export const { useSession } = authClient;

/** Sign out, then reload on the home page so server-rendered UI resets too. */
export async function signOutAndGoHome(): Promise<void> {
  await authClient.signOut();
  window.location.assign("/");
}
