import "server-only";

import { z } from "zod";

import { signInState } from "@/features/users/sign-in-state";
import { auth } from "@/shared/lib/auth/auth";

/**
 * The set-up and reset link's door (/reset-password?token=…). No session:
 * the token is the key, so this only reads what its holder may know anyway.
 * Choosing a password signs the person straight in, from the browser
 * (ResetPasswordForm: Better Auth's resetPassword, then signIn.email, so
 * both keep their rate limits), and resetPassword answers with no email, so
 * the page learns whose link it is here first. Nothing here spends the
 * token; finishing the reset does.
 */

export interface ResetLink {
  /** The login's email: the browser signs in with it and the new password. */
  email: string;
  /** An admin-made login that has never signed in (signInState "never"): choosing its first password. */
  setup: boolean;
}

/** Better Auth's tokens are 24 letters and digits; anything else can't be one. */
const tokenSchema = z.string().regex(/^[A-Za-z0-9]{1,64}$/);

/**
 * Whose link it is, or null when the token is missing, wrong, used or past
 * its hour, or the login is deactivated (deactivating spends its links too).
 */
export async function getResetLink(token: unknown): Promise<ResetLink | null> {
  const parsed = tokenSchema.safeParse(token);
  if (!parsed.success) return null;
  const { internalAdapter } = await auth.$context;
  // Better Auth's own row for the link (password.mjs): identifier reset-password:<token>, value the user id.
  const link = await internalAdapter.findVerificationValue(`reset-password:${parsed.data}`);
  if (!link || link.expiresAt < new Date()) return null;
  const user = await internalAdapter.findUserById(link.value);
  // The admin plugin's and the app's own user fields: the row has them, Better Auth's context types don't.
  if (!user || ("banned" in user && user.banned === true)) return null;
  const accounts = await internalAdapter.findAccounts(user.id);
  const sessions = await internalAdapter.listSessions(user.id);
  const phoneVerified = "phoneVerified" in user && user.phoneVerified === true;
  return {
    email: user.email,
    setup:
      signInState({
        providers: accounts.map((account) => account.providerId),
        emailVerified: user.emailVerified,
        phoneVerified,
        hasSession: sessions.length > 0,
      }) === "never",
  };
}
