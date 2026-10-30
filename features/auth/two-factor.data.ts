import "server-only";

import { APIError } from "better-auth/api";
import { z } from "zod";

import { auth } from "@/shared/lib/auth/auth";
import { stepUpStillValid } from "@/shared/lib/auth/step-up";
import { AccessDenied, InvalidFields, parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { authRequestHeaders, getSession, type AppSession } from "@/shared/lib/utils/auth-utils";

/**
 * Admin two-factor (rule 13.2, ARCHITECTURE section 9): set up an
 * authenticator app with backup codes, and pass the step-up that lets this
 * session use the admin for the next ADMIN_STEP_UP_HOURS (auth-utils.ts
 * checks session.twoFactorVerifiedAt, which auth.ts stamps on a right code).
 *
 * Every call goes through Better Auth's twoFactor plugin, so auth.ts's hooks
 * apply: wrong step-up codes count toward the account lock, and showing the
 * QR code again, making new backup codes or turning two-factor off need a
 * step-up in the last 15 minutes (TWO_FACTOR_STEP_UP_REQUIRED). The plugin
 * also asks an account that has a password for it on those calls and on
 * setup (`hasPassword`).
 *
 * Admins only, and on purpose without the step-up itself: this is where it
 * happens. Recovery without a code is database/scripts/reset-admin-2fa.ts.
 */

/** Why a two-factor call failed, for the screen to choose what to ask next. */
export type TwoFactorProblem =
  /** Show the QR again, new backup codes, turn off: enter a code first, then retry. */
  | "STEP_UP_REQUIRED"
  | "WRONG_CODE"
  | "WRONG_PASSWORD"
  /** Too many wrong codes: the account's codes are locked for a while. */
  | "LOCKED"
  /** Turning it off needs a session signed in within the last day. */
  | "SIGN_IN_AGAIN"
  | "ALREADY_ON"
  | "NOT_ON";

/** A two-factor failure that's safe to show, with what went wrong. */
export class TwoFactorError extends UserFacingError {
  constructor(
    readonly problem: TwoFactorProblem,
    message: string,
    status: 400 | 401 | 403 | 409 = 400
  ) {
    super(message, status);
    this.name = "TwoFactorError";
  }
}

export interface TwoFactorState {
  /** An authenticator app is set up and confirmed. */
  enrolled: boolean;
  /**
   * This session passed a code (at sign-in, at enrolment or at the step-up)
   * in the last ADMIN_STEP_UP_HOURS; an older one asks for a code again.
   */
  verifiedThisSession: boolean;
  /** The account has a password, which the plugin asks for on setup and changes. */
  hasPassword: boolean;
}

// ============================================================================
// INPUT
// ============================================================================

const passwordSchema = z.object({ password: z.string().max(256).optional() }).default({});

const confirmSchema = z.object({ code: z.string().max(64) });

const stepUpSchema = z.object({
  code: z.string().max(64),
  /** "app": the 6 digits from the authenticator; "backup": one saved backup code. */
  method: z.enum(["app", "backup"]).default("app"),
});

/** The 6 digits, whatever spaces were typed or pasted with them. */
function appCode(raw: string): string {
  const code = raw.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) {
    throw new InvalidFields({ code: ["Enter the 6 digits from your authenticator app."] });
  }
  return code;
}

/**
 * A backup code as the plugin stores it ("Ab3dE-9xYz1": case matters), so
 * one typed without its dash or with spaces still matches.
 */
function backupCode(raw: string): string {
  const code = raw.replace(/\s+/g, "");
  if (/^[A-Za-z0-9]{10}$/.test(code)) return `${code.slice(0, 5)}-${code.slice(5)}`;
  if (!/^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/.test(code)) {
    throw new InvalidFields({ code: ["Enter one of your backup codes, like Ab3dE-9xYz1."] });
  }
  return code;
}

/** A password only when one was typed; the plugin checks it when the account has one. */
function passwordBody(password: string | undefined): { password?: string } {
  return password ? { password } : {};
}

// ============================================================================
// ACCESS AND ERRORS
// ============================================================================

/** A signed-in admin (the real role: the step-up is what this door is for). */
async function assertAdminSession(): Promise<AppSession> {
  const session = await getSession();
  if (!session) throw new AccessDenied("Sign in to continue.", 401);
  if (!session.user.isAdmin) throw new AccessDenied("Two-factor here is for admins.", 403);
  return session;
}

/** An admin with an authenticator app set up. */
async function assertEnrolledAdmin(): Promise<AppSession> {
  const session = await assertAdminSession();
  if (!session.user.twoFactorEnabled) {
    throw new TwoFactorError("NOT_ON", "Two-factor isn't on for this account yet.", 409);
  }
  return session;
}

/** Better Auth's answer as a TwoFactorError the screen can act on; anything else is rethrown. */
function translated(error: unknown): unknown {
  if (!(error instanceof APIError)) return error;
  const code = typeof error.body?.code === "string" ? error.body.code : "";
  switch (code) {
    case "TWO_FACTOR_STEP_UP_REQUIRED":
      return new TwoFactorError(
        "STEP_UP_REQUIRED",
        "Enter a code from your authenticator app first.",
        403
      );
    case "INVALID_CODE":
      return new TwoFactorError(
        "WRONG_CODE",
        "That code didn't work. Enter the newest one your app shows."
      );
    case "INVALID_BACKUP_CODE":
      return new TwoFactorError(
        "WRONG_CODE",
        "That backup code didn't work. Each one works only once."
      );
    case "ACCOUNT_TEMPORARILY_LOCKED":
    case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
      return new TwoFactorError(
        "LOCKED",
        error.body?.message || "Too many wrong codes. Try again in 15 minutes.",
        409
      );
    case "INVALID_PASSWORD":
      return new TwoFactorError("WRONG_PASSWORD", "That password isn't right.");
    case "SESSION_NOT_FRESH":
      return new TwoFactorError(
        "SIGN_IN_AGAIN",
        "For safety, sign out and back in, then turn it off.",
        403
      );
    case "TOTP_ALREADY_ENABLED":
      return new TwoFactorError("ALREADY_ON", "Two-factor is already on.", 409);
    case "TOTP_NOT_ENABLED":
    case "TWO_FACTOR_NOT_ENABLED":
    case "BACKUP_CODES_NOT_ENABLED":
      return new TwoFactorError("NOT_ON", "Two-factor isn't on for this account yet.", 409);
  }
  if (error.statusCode === 429) {
    return new TwoFactorError("LOCKED", "Too many tries. Wait a few minutes and try again.", 409);
  }
  if (error.statusCode === 401) return new AccessDenied("Sign in again to continue.", 401);
  return error;
}

/** Runs one Better Auth call, turning its errors into ones the screen understands. */
async function viaAuth<T>(call: (requestHeaders: Headers) => Promise<T>): Promise<T> {
  try {
    return await call(await authRequestHeaders());
  } catch (error) {
    throw translated(error);
  }
}

/**
 * After two-factor goes on or off, every other session of the account ends,
 * so one that passed a code with the old factor (a lost laptop) doesn't
 * count again once it's set up anew. Better Auth has just signed this device
 * in again, and cookies() already holds that new session, so it stays.
 */
async function signOutOtherDevices(): Promise<void> {
  try {
    await auth.api.revokeOtherSessions({ headers: await authRequestHeaders() });
  } catch (error) {
    // The change itself went through, and setup still has its backup codes to show.
    console.error("Signing out other devices after a two-factor change failed:", error);
  }
}

// ============================================================================
// READS
// ============================================================================

/**
 * Whether the signed-in admin has two-factor on, and whether this session
 * passed it (rule 13.2).
 */
export async function getMyTwoFactorState(): Promise<TwoFactorState> {
  const session = await assertAdminSession();
  const methods = await viaAuth((requestHeaders) =>
    auth.api.listUserAccounts({ headers: requestHeaders })
  );
  const enrolled = session.user.twoFactorEnabled;
  return {
    enrolled,
    verifiedThisSession: enrolled && stepUpStillValid(session.session.twoFactorVerifiedAt),
    hasPassword: methods.some((method) => method.providerId === "credential"),
  };
}

// ============================================================================
// SETUP
// ============================================================================

/**
 * The TOTP secret's URI (for the QR code) and the backup codes. Starting
 * again before confirming replaces both, so only the last QR shown works.
 * Takes `{ password }` when the account has one.
 */
export async function startEnrollment(
  raw: unknown = {}
): Promise<{ totpUri: string; backupCodes: string[] }> {
  const { password } = parseOrThrow(passwordSchema, raw);
  const session = await assertAdminSession();
  if (session.user.twoFactorEnabled) {
    throw new TwoFactorError("ALREADY_ON", "Two-factor is already on.", 409);
  }
  const result = await viaAuth((requestHeaders) =>
    auth.api.enableTwoFactor({
      headers: requestHeaders,
      body: { method: "totp", ...passwordBody(password) },
    })
  ).catch((error: unknown) => {
    // The account says off, but a confirmed authenticator is still stored.
    if (error instanceof TwoFactorError && error.problem === "ALREADY_ON") {
      throw new UserFacingError(
        "Two-factor is half set up on this account. Ask the developer to reset it (reset-admin-2fa.ts), then set it up again.",
        409
      );
    }
    throw error;
  });
  if (!("totpURI" in result) || !result.totpURI || !result.backupCodes) {
    throw new Error("Two-factor setup returned no authenticator link.");
  }
  return { totpUri: result.totpURI, backupCodes: result.backupCodes };
}

/**
 * The first code from the app turns two-factor on. Better Auth replaces this
 * session with a new one, which auth.ts stamps as verified, and the
 * account's other devices are signed out.
 */
export async function confirmEnrollment(raw: unknown): Promise<void> {
  const input = parseOrThrow(confirmSchema, raw);
  const code = appCode(input.code);
  const session = await assertAdminSession();
  if (session.user.twoFactorEnabled) {
    throw new TwoFactorError("ALREADY_ON", "Two-factor is already on.", 409);
  }
  await viaAuth((requestHeaders) =>
    auth.api.verifyTOTP({ headers: requestHeaders, body: { code } })
  );
  await signOutOtherDevices();
}

// ============================================================================
// STEP-UP
// ============================================================================

/** The step-up: a TOTP or backup code stamps this session. */
export async function verifyStepUp(raw: unknown): Promise<void> {
  const input = parseOrThrow(stepUpSchema, raw);
  const code = input.method === "app" ? appCode(input.code) : backupCode(input.code);
  await assertEnrolledAdmin();
  await viaAuth((requestHeaders) =>
    input.method === "app"
      ? auth.api.verifyTOTP({ headers: requestHeaders, body: { code } })
      : auth.api.verifyBackupCode({ headers: requestHeaders, body: { code } })
  );
}

// ============================================================================
// CHANGES (each needs a step-up in the last 15 minutes)
// ============================================================================

/** The authenticator link again, to add the account to a new phone. Takes `{ password }` when the account has one. */
export async function revealTotpUri(raw: unknown = {}): Promise<{ totpUri: string }> {
  const { password } = parseOrThrow(passwordSchema, raw);
  await assertEnrolledAdmin();
  const result = await viaAuth((requestHeaders) =>
    auth.api.getTOTPURI({ headers: requestHeaders, body: passwordBody(password) })
  );
  return { totpUri: result.totpURI };
}

/** New backup codes; the old ones stop working. Takes `{ password }` when the account has one. */
export async function regenerateBackupCodes(raw: unknown = {}): Promise<{ backupCodes: string[] }> {
  const { password } = parseOrThrow(passwordSchema, raw);
  await assertEnrolledAdmin();
  const result = await viaAuth((requestHeaders) =>
    auth.api.generateBackupCodes({ headers: requestHeaders, body: passwordBody(password) })
  );
  return { backupCodes: result.backupCodes };
}

/**
 * Turns two-factor off. Better Auth signs this device in again with a fresh
 * session, so with REQUIRE_ADMIN_2FA=1 the admin sets it up again before
 * using the admin; other devices are signed out. Takes `{ password }` when
 * the account has one.
 */
export async function disableTwoFactor(raw: unknown = {}): Promise<void> {
  const { password } = parseOrThrow(passwordSchema, raw);
  await assertEnrolledAdmin();
  await viaAuth((requestHeaders) =>
    auth.api.disableTwoFactor({ headers: requestHeaders, body: passwordBody(password) })
  );
  await signOutOtherDevices();
}
