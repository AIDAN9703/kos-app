import "server-only";

import { APIError } from "better-auth/api";
import { headers } from "next/headers";
import { z } from "zod";

import { signUpSchema } from "@/features/auth/auth.validation";
import { authErrorMessage, codeErrorMessage, type AuthError } from "@/features/auth/auth-errors";
import { auth } from "@/shared/lib/auth/auth";
import { takeTry } from "@/shared/lib/auth/try-limit";
import { parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { getClientIp } from "@/shared/lib/utils/rate-limit";
import * as accountsService from "./owner-accounts.service";

/**
 * Signing in from an owner invite's page with the invited email, which never
 * reaches the browser (the page shows it partly hidden): an emailed code, or
 * a new account with a password. The link is the key. Each calls Better
 * Auth's own endpoint on the server, so its hooks run (3 codes per address
 * per 10 minutes, the breached-password check, the deactivated check) and
 * the session cookie is set (nextCookies); the per-caller limits its HTTP
 * route would add are here instead. Joining is the invite page's, once the
 * person lands back on it signed in (acceptOwnerInvite).
 */

const tokenSchema = z.string().min(20, "This invite link isn't valid.").max(200);
const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "Enter the 6-digit code");
const inviteSignUpSchema = signUpSchema.omit({ email: true, rememberMe: true });

/**
 * Refuses once this caller, or this invite, has tried too often in ten
 * minutes. The count keeps neither the address nor the token (try-limit.ts).
 */
async function throttle(tries: { what: string; value: string; max: number }[]): Promise<void> {
  for (const { what, value, max } of tries) {
    if (!(await takeTry(what, value, { window: 10 * 60, max }))) {
      throw new UserFacingError("Too many attempts. Please wait a few minutes and try again.", 409);
    }
  }
}

/** Better Auth's refusal, in the words the browser's forms use; anything else is rethrown. */
function refused(
  error: unknown,
  words: (e: AuthError, fallback: string) => string,
  fallback: string
): never {
  if (error instanceof APIError) {
    throw new UserFacingError(
      words(
        { code: error.body?.code, message: error.body?.message, status: error.statusCode },
        fallback
      )
    );
  }
  throw error;
}

/** Emails a sign-in code to the invited email (it makes the account if there's none). */
export async function sendInviteCode(rawToken: unknown): Promise<void> {
  const token = parseOrThrow(tokenSchema, rawToken);
  await throttle([{ what: "invite-code", value: await getClientIp(), max: 20 }]);
  const email = await accountsService.openInviteEmail(token);
  try {
    await auth.api.sendVerificationOTP({
      body: { email, type: "sign-in" },
      headers: await headers(),
    });
  } catch (error) {
    refused(error, codeErrorMessage, "We couldn't send a code. Please try again.");
  }
}

/** Signs in as the invited email with the code from the email. */
export async function signInWithInviteCode(rawToken: unknown, rawCode: unknown): Promise<void> {
  const token = parseOrThrow(tokenSchema, rawToken);
  const otp = parseOrThrow(codeSchema, rawCode);
  await throttle([
    { what: "invite-code-check", value: await getClientIp(), max: 20 },
    { what: "invite-code-check-link", value: token, max: 8 },
  ]);
  const email = await accountsService.openInviteEmail(token);
  try {
    await auth.api.signInEmailOTP({ body: { email, otp }, headers: await headers() });
  } catch (error) {
    refused(error, codeErrorMessage, "We couldn't sign you in. Please try again.");
  }
}

/**
 * A new account with the invited email and a password, signed in at once.
 * Its email isn't confirmed yet: joining confirms it (acceptInvite).
 */
export async function signUpFromInvite(rawToken: unknown, input: unknown): Promise<void> {
  const token = parseOrThrow(tokenSchema, rawToken);
  const v = parseOrThrow(inviteSignUpSchema, input);
  await throttle([
    { what: "invite-sign-up", value: await getClientIp(), max: 10 },
    { what: "invite-sign-up-link", value: token, max: 5 },
  ]);
  const email = await accountsService.openInviteEmail(token);
  const firstName = v.firstName.trim();
  const lastName = v.lastName.trim();
  try {
    await auth.api.signUpEmail({
      body: {
        email,
        password: v.password,
        name: `${firstName} ${lastName}`.trim(),
        firstName,
        lastName,
        phoneNumber: v.phoneNumber || undefined,
      },
      headers: await headers(),
    });
  } catch (error) {
    refused(error, authErrorMessage, "Couldn't create your account.");
  }
}
