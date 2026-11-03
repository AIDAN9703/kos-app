import { betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import {
  admin,
  customSession,
  emailOTP,
  haveIBeenPwned,
  lastLoginMethod,
  twoFactor,
} from "better-auth/plugins";
import { waitUntil } from "@vercel/functions";
import { compare, hash } from "bcryptjs";
import { and, count, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
// zod's v4 email rule, as Better Auth's endpoints check an address (they check it again).
import * as z from "zod/v4";

import { db } from "@/database/client";
import {
  users,
  sessions,
  accounts,
  authVerifications,
  rateLimits,
  twoFactors,
} from "@/database/schema";
import { linkCustomerToUser } from "@/features/customers/use-cases";
import { sendNow } from "@/features/messaging/send";
import type { TemplateData, TemplateName } from "@/features/messaging/templates";
import { hasMembership } from "@/features/owner-accounts/owner-accounts.service";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { formatPhoneNumberE164 } from "@/shared/lib/utils/general-utils";
import { systemActor } from "./actor";
import { authSecret } from "./auth-secret";
import { ac, roles, DEFAULT_ROLE, parseRoles } from "./permissions";
import { phoneBookingPlugin } from "./phone-booking-plugin";
import { displayName, toSessionUser } from "./session-user";
import { stepUpStillValid } from "./step-up";

/**
 * The one authentication setup for the whole app: email + password, Google,
 * a code by email (sign-in and sign-up, confirming the signed-in account's
 * email, and changing it: never a link), texted codes in the booking flow,
 * admin two-factor (TOTP and backup codes), roles, and the signed-in session.
 *
 * Server code reads the session through shared/lib/utils/auth-utils.ts;
 * browser code through shared/lib/auth/auth-client.ts.
 *
 * Account emails leave through features/messaging (sendNow), which writes a
 * message row and applies the outside-production delivery rules. A verified
 * email links the person's customer record (linkCustomerToUser) from the hooks
 * below, and a linked record's email follows a newly confirmed one; Better
 * Auth runs its database after-hooks once its transaction has committed, so
 * each link is its own transaction.
 */

const baseURL = getBaseUrl();

/** The account hooks act as the system: there is no staff member behind them. */
const AUTH_ACTOR = systemActor("auth");

/** A sign-in code is good for this long, and 5 wrong tries spend it. */
const SIGN_IN_CODE_MINUTES = 10;
const SIGN_IN_CODE_TRIES = 5;

/** Same scheme the old sign-up used, so usernames stay recognisable. */
function makeUsername(email: string): string {
  return `${email.split("@")[0]}_${Math.floor(Math.random() * 10000)}`;
}

/**
 * Google's id token carries the person's photo. Save it to their KOS profile
 * when they have none, so it shows however they sign in afterwards.
 */
async function fillMissingPhotoFromGoogle(account: {
  providerId: string;
  userId: string;
  idToken?: string | null;
}) {
  if (account.providerId !== "google" || !account.idToken) return;
  try {
    const claims = JSON.parse(
      Buffer.from(account.idToken.split(".")[1], "base64url").toString("utf8")
    );
    if (typeof claims.picture !== "string") return;
    await db
      .update(users)
      .set({ profileImage: claims.picture })
      .where(
        and(
          eq(users.id, account.userId),
          or(isNull(users.profileImage), eq(users.profileImage, ""))
        )
      );
  } catch (error) {
    console.error("Saving the Google photo failed:", error);
  }
}

/** Local development only: print account links so they can be opened without an inbox (never in production). */
function logLinkInDevelopment(kind: string, email: string, url: string) {
  if (process.env.NODE_ENV === "development")
    console.info(`[auth] ${kind} link for ${email}: ${url}`);
}

/** Local development only: print email codes, which off production go to Resend's test inbox (never in production). */
function logCodeInDevelopment(kind: string, email: string, code: string) {
  if (process.env.NODE_ENV === "development")
    console.info(`[auth] ${kind} code for ${email}: ${code}`);
}

type CodePurpose = TemplateData["auth.sign_in_code"]["purpose"];

/** What each kind of emailOTP code says it's for; null: that flow is off and nothing is sent. */
const CODE_PURPOSES: Record<
  "sign-in" | "email-verification" | "forget-password" | "change-email",
  CodePurpose | null
> = {
  "sign-in": "sign-in",
  "email-verification": "confirm-email",
  "change-email": "change-email",
  "forget-password": null,
};

/** How each code is named in the development log. */
const CODE_LOG_KINDS: Record<CodePurpose, string> = {
  "sign-in": "sign-in",
  "confirm-email": "email confirmation",
  "approve-email-change": "email change approval",
  "change-email": "new email",
};

/**
 * Sends an account email without making the request wait for it (no timing
 * hint about whether an account exists), kept alive past the response on
 * Vercel (waitUntil). A failure is logged by template and account id, never
 * by address (a sign-in code may go to an address with no account yet).
 */
function sendAuthEmail<T extends TemplateName>(
  template: T,
  to: { address: string; name?: string | null },
  data: TemplateData[T],
  userId?: string
): void {
  const whose = userId ? ` for user ${userId}` : "";
  waitUntil(
    sendNow({ channel: "EMAIL", template, data, to, audience: "auth", links: {} })
      .then((sent) => {
        if (!sent) console.error(`[auth] ${template}${whose} was not sent`);
      })
      .catch((error) => console.error(`[auth] ${template}${whose} failed:`, error))
  );
}

/** The person's first name for a greeting, as Better Auth hands us the user. */
function firstNameOf(user: { name: string; firstName?: unknown }): string | null {
  const first = typeof user.firstName === "string" ? user.firstName : null;
  return first || user.name || null;
}

/** Links (or creates) the customer for a user whose email is verified. Never throws: sign-in must not fail on it. */
async function linkCustomer(userId: string): Promise<void> {
  try {
    await runUseCase(linkCustomerToUser, { userId }, AUTH_ACTOR);
  } catch (error) {
    console.error("Linking the customer to the account failed:", error);
  }
}

/**
 * An email confirmed from outside the account takes the phone's proof with it.
 *
 * This is the mirror of Better Auth's revokeUnprovenAccountAccess. When an
 * email-code sign-in reaches an account whose email was never confirmed,
 * Better Auth deletes the passwords, Google links and sessions that account
 * gathered before, since nothing shows they belong to whoever reads that
 * inbox. It doesn't know our texted-code sign-in, which trusts phone_verified
 * alone. Phone sign-up takes any email, so someone could sign up first with a
 * stranger's email and their own phone, and still sign in by text after the
 * real owner confirmed the email and their trips linked to the account (with
 * that phone copied onto their customer record).
 *
 * So whenever an email is confirmed from outside the account, phone_verified
 * goes false in the same write that confirms the email, before any customer
 * link can read it. From outside means: an email-code sign-in into an
 * unconfirmed account (always, as Better Auth treats it; user.update.before
 * below), a finished password reset (onPasswordReset) and a first
 * confirmation by accepting an owner invite (acceptInvite in
 * owner-accounts.service.ts). The cost: someone who signed up by text and
 * later confirms their email from outside signs in by email after that, not
 * by text.
 *
 * Everything else that confirms an email happens inside the account and
 * leaves the phone alone, since that person proved the phone as well:
 * - a confirm code (the booking's email step, profile's Verify):
 *   beforeAuthHook refuses it unless the request is signed in as that email.
 *   Its path stays in the list as a second guard, should that refusal ever
 *   let one through.
 * - the profile's email change (/email-otp/change-email, not in the list):
 *   Better Auth's own session check signs it in as the account, and its code
 *   is stored under the account's current address (EMAIL_CHANGE_REQUEST_PATH).
 * No link confirms anything any more: beforeAuthHook turns every
 * "/verify-email" token away before it's read. That path stays in the list as
 * a second guard too, where it always counts as from outside.
 */
const EMAIL_PROOF_PATHS = new Set([
  "/sign-in/email-otp",
  "/verify-email",
  "/email-otp/verify-email",
]);

/** The address a request proves it reads mail for: the email code's (null for a link, which proves nothing now). */
export function provenEmail(request: { path?: string; body?: unknown }): string | null {
  if (request.path === "/verify-email") return null;
  const email = (request.body as { email?: unknown } | undefined)?.email;
  return typeof email === "string" ? email.toLowerCase() : null;
}

/**
 * Whether an email confirmed on this path was confirmed from outside the
 * account: an email-code sign-in always is; a confirm code is unless the
 * request is signed in as the address it proves (a link proves none).
 */
export function confirmedFromOutside(
  path: string,
  proven: string | null,
  signedInEmail: string | null | undefined
): boolean {
  if (path === "/sign-in/email-otp") return true;
  return !proven || !signedInEmail || signedInEmail.toLowerCase() !== proven;
}

type UserUpdateBefore = NonNullable<
  NonNullable<
    NonNullable<NonNullable<BetterAuthOptions["databaseHooks"]>["user"]>["update"]
  >["before"]
>;

/**
 * Better Auth's user.update.before: when it confirms an email from outside
 * the account, phone_verified goes false in the same write. `ctx` is the
 * endpoint's own context, so its session is the request's (none is read for
 * an email-code sign-in, which always counts).
 */
export const forgetPhoneWhenProvenFromOutside: UserUpdateBefore = async (data, ctx) => {
  if (data.emailVerified !== true || !ctx?.path || !EMAIL_PROOF_PATHS.has(ctx.path)) return;
  const signedIn = ctx.path === "/sign-in/email-otp" ? null : await getSessionFromCtx(ctx);
  if (!confirmedFromOutside(ctx.path, provenEmail(ctx), signedIn?.user.email)) return;
  return { data: { ...data, phoneVerified: false } };
};

/**
 * An email is confirmed by a 6-digit code typed while signed in as that
 * account, never by a link (AUTH-2). A password sign-up takes any email and
 * signs the person in; a "Confirm my email" link, which anyone could have
 * re-sent without a session, let the real owner of the address confirm the
 * account while whoever signed up kept their password and session, and the
 * owner's trips then linked to it. A code works only inside the account.
 * (The real owner can still sign in with an email code: Better Auth's
 * revokeUnprovenAccountAccess clears an unconfirmed account's password and
 * sessions first.) The profile's email change is by code too
 * (EMAIL_CHANGE_REQUEST_PATH, below).
 */
const CONFIRM_BY_CODE_PAGE = "/profile/settings?confirm=code";

/**
 * Where an old email link lands ("Confirm my email", or the email change's
 * approve and confirm links): the profile, with the code step open, if
 * signed in, else sign-in. It confirms and changes nothing.
 */
export function oldEmailLinkTarget(signedIn: boolean): string {
  return signedIn ? CONFIRM_BY_CODE_PAGE : "/sign-in";
}

/** Whether the request is signed in as the address it names (both lowercased and trimmed). */
export function signedInAs(sessionEmail: string | null | undefined, email: unknown): boolean {
  if (!sessionEmail || typeof email !== "string") return false;
  return sessionEmail.trim().toLowerCase() === email.trim().toLowerCase();
}

/** The answer to a confirm code, or a request for one, from outside the account. */
function signInFirstError(step: "send" | "verify"): APIError {
  return new APIError("FORBIDDEN", {
    code: "SIGN_IN_TO_CONFIRM_EMAIL",
    message:
      step === "verify"
        ? "Sign in first, then enter the code."
        : "Sign in first, then ask for a code.",
  });
}

/**
 * The before-hook half of confirming by code:
 * - GET /verify-email is refused, whatever its token: nothing in the app
 *   sends a link to it any more. An old link still in an inbox (a plain
 *   confirm link, or the old email change's) redirects, with no error page,
 *   to the profile's code step in a signed-in browser, else to sign-in.
 * - /email-otp/verify-email, and asking for an email-verification code, need
 *   a session whose email is the one in the body.
 * Returns true when it handled the path (the rest of the hook doesn't apply).
 */
async function confirmByCodeOnly(
  ctx: Parameters<typeof getSessionFromCtx>[0] & {
    path?: string;
    body?: unknown;
    redirect: (url: string) => Error;
  }
): Promise<boolean> {
  if (ctx.path === "/verify-email") {
    const signedIn = await getSessionFromCtx(ctx);
    throw ctx.redirect(oldEmailLinkTarget(Boolean(signedIn)));
  }
  const body = ctx.body as { email?: unknown; type?: unknown } | undefined;
  const step =
    ctx.path === "/email-otp/verify-email"
      ? "verify"
      : ctx.path === "/email-otp/send-verification-otp" && body?.type === "email-verification"
        ? "send"
        : null;
  if (!step) return false;
  const signedIn = await getSessionFromCtx(ctx);
  if (!signedInAs(signedIn?.user.email, body?.email)) throw signInFirstError(step);
  return true;
}

/**
 * The profile's email change, by code (AUTH-2's option (a)), on Better Auth's
 * emailOTP change-email. The old link flow (core /change-email: an approve
 * link to the old address, then a "Confirm my new email" link to the new one)
 * is off. That last link worked for whoever opened it, even signed out (it
 * signed them in): someone could sign up with their own address and a
 * password, change the email to a stranger's, and the account took the
 * stranger's address and trips the moment the stranger clicked, while the
 * person who signed up kept the password.
 *
 * Now every step is typed into the signed-in profile:
 * 1. A CONFIRMED account proves its current inbox first. Asking for the
 *    change (/email-otp/request-email-change) without a code emails one to
 *    the current address, naming the new one; asking again with it spends it.
 * 2. Better Auth emails a code to the new address. To an address that already
 *    has an account it sends nothing and answers the same, so the profile
 *    can't be used to find out who has an account.
 * 3. /email-otp/change-email with that code sets the new email, confirmed,
 *    links the customer with it, or moves their linked customer's email to it
 *    (afterEmailVerification), and puts the new email in the session cookie.
 *    Better Auth's session check (sensitiveSessionMiddleware) holds both
 *    endpoints to a signed-in account, and the code is stored under the
 *    account's current address and the new one, so it works nowhere else: not
 *    signed out, not in another account, not to sign in or to confirm. The
 *    phone stays verified: this is inside the account (EMAIL_PROOF_PATHS).
 *
 * Why this and not the plugin's changeEmail.verifyCurrentEmail: that asks
 * EVERY account for a code from its current address, and an unconfirmed
 * account's address may be a typo nobody reads (nothing is linked to it yet),
 * so it could never fix it. This asks only a confirmed one. Its code is its
 * own kind (approve-email-change-otp-<current>-<new>), kept as the plugin
 * keeps its codes (hashed, "<hash>:<tries>", in Better Auth's verification
 * table) and spent the same way: single use, 5 tries, 10 minutes. It approves
 * only the change its email names. A right one marks this session approved
 * for that change (this current address to that new one) while the code
 * would have lasted, so "Send a new code" for the new address doesn't ask for
 * another. Once the account's address is something else (changed in another
 * session, say), that mark approves nothing: the new current address must
 * approve.
 *
 * Better Auth's session check here is that the session is valid, not how old
 * it is (1.7.7); the code from the current inbox is what a confirmed account
 * must show.
 */
const EMAIL_CHANGE_REQUEST_PATH = "/email-otp/request-email-change";

/** The approval code's identifier: the account's current address, and the address it approves. */
const approvalCodeId = (current: string, next: string) =>
  `approve-email-change-otp-${current}-${next}`;

/** Marks a session that spent an approval code; the row's value is that code's identifier (both addresses). */
const approvedSessionId = (sessionId: string) => `email-change-approved-${sessionId}`;

const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000);

/** As the emailOTP plugin keeps a code with storeOTP "hashed": SHA-256, base64url, no padding. */
const hashCode = (code: string) => createHash("sha256").update(code).digest("base64url");

function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Better Auth's own answers to a code (the emailOTP plugin's), which the browser already words. */
function codeError(code: "INVALID_OTP" | "OTP_EXPIRED" | "TOO_MANY_ATTEMPTS"): APIError {
  if (code === "TOO_MANY_ATTEMPTS")
    return new APIError("FORBIDDEN", { code, message: "Too many attempts" });
  return new APIError("BAD_REQUEST", {
    code,
    message: code === "OTP_EXPIRED" ? "OTP expired" : "Invalid OTP",
  });
}

type HookContext = Parameters<typeof getSessionFromCtx>[0];
type InternalAdapter = HookContext["context"]["internalAdapter"];

/**
 * Spends an approval code the way the plugin spends its own: the row is
 * taken first, so only one right try can win; a wrong one puts it back with
 * one more try counted, and the 5th wrong try leaves it spent.
 */
async function spendApprovalCode(
  adapter: InternalAdapter,
  identifier: string,
  code: string
): Promise<void> {
  const existing = await adapter.findVerificationValue(identifier);
  if (existing && existing.expiresAt < new Date()) {
    await adapter.deleteVerificationByIdentifier(identifier);
    throw codeError("OTP_EXPIRED");
  }
  const taken = await adapter.consumeVerificationValue(identifier);
  if (!taken) throw codeError("INVALID_OTP");
  const split = taken.value.lastIndexOf(":");
  if (split < 0) throw codeError("INVALID_OTP");
  const stored = taken.value.slice(0, split);
  const tries = Number.parseInt(taken.value.slice(split + 1), 10) || 0;
  if (tries >= SIGN_IN_CODE_TRIES) throw codeError("TOO_MANY_ATTEMPTS");
  if (!sameHash(hashCode(code), stored)) {
    await adapter.createVerificationValue({
      identifier,
      value: `${stored}:${tries + 1}`,
      expiresAt: taken.expiresAt,
    });
    throw codeError("INVALID_OTP");
  }
}

/** Emails a confirmed account's current address the code that approves changing it to `newEmail`. */
async function sendApprovalCode(
  adapter: InternalAdapter,
  user: { id: string; email: string; name: string },
  newEmail: string
): Promise<void> {
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const identifier = approvalCodeId(user.email.toLowerCase(), newEmail);
  // A new code replaces the last one, as the plugin's do.
  await adapter.deleteVerificationByIdentifier(identifier);
  await adapter.createVerificationValue({
    identifier,
    value: `${hashCode(code)}:0`,
    expiresAt: minutesFromNow(SIGN_IN_CODE_MINUTES),
  });
  logCodeInDevelopment(CODE_LOG_KINDS["approve-email-change"], user.email, code);
  sendAuthEmail(
    "auth.sign_in_code",
    { address: user.email, name: user.name },
    { code, expiresInMinutes: SIGN_IN_CODE_MINUTES, purpose: "approve-email-change", newEmail },
    user.id
  );
}

/**
 * The before-hook half of the email change, on /email-otp/request-email-change.
 * True when it emailed the current address an approval code (the request
 * stops there); false to let Better Auth carry on and email the new address:
 * an unconfirmed account, an approval code just spent, or this session
 * already approved for that address. Anything else from a confirmed account
 * is refused here, so it never reaches the endpoint unapproved.
 */
async function approveEmailChangeFirst(ctx: HookContext & { body?: unknown }): Promise<boolean> {
  const current = await getSessionFromCtx(ctx);
  if (!current) {
    throw new APIError("UNAUTHORIZED", { code: "UNAUTHORIZED", message: "Unauthorized" });
  }
  if (!current.user.emailVerified) return false;
  const body = (ctx.body ?? {}) as { newEmail?: unknown; otp?: unknown };
  const email = current.user.email.toLowerCase();
  const newEmail = typeof body.newEmail === "string" ? body.newEmail.toLowerCase() : "";
  if (!z.email().safeParse(newEmail).success) {
    throw new APIError("BAD_REQUEST", { code: "INVALID_EMAIL", message: "Invalid email" });
  }
  if (newEmail === email) throw new APIError("BAD_REQUEST", { message: "Email is the same" });

  const adapter = ctx.context.internalAdapter;
  const change = approvalCodeId(email, newEmail);
  const sessionApproval = approvedSessionId(current.session.id);
  if (typeof body.otp === "string" && body.otp.trim() !== "") {
    await spendApprovalCode(adapter, change, body.otp.trim());
    await adapter.deleteVerificationByIdentifier(sessionApproval);
    await adapter.createVerificationValue({
      identifier: sessionApproval,
      value: change,
      expiresAt: minutesFromNow(SIGN_IN_CODE_MINUTES),
    });
    // Spent here. Better Auth would only log a warning about a code it doesn't ask for.
    delete body.otp;
    return false;
  }
  // This exact change: the same current address too, so an approval from an
  // address the account has since left approves nothing.
  const approval = await adapter.findVerificationValue(sessionApproval);
  if (approval && approval.expiresAt > new Date() && approval.value === change) return false;
  await sendApprovalCode(adapter, current.user, newEmail);
  return true;
}

/** The step-up proof the admin door checks (section 9): this session passed a TOTP or backup code. */
const TWO_FACTOR_VERIFY_PATHS = new Set([
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
]);

/**
 * Endpoints that show, replace or remove an enrolled account's second factor.
 * A bare session (which anyone with the inbox can get by email code) must not
 * read the TOTP secret, mint backup codes or turn two-factor off, or the
 * step-up protects nothing (rule 13.2). They need a step-up passed in the last
 * TWO_FACTOR_MANAGE_MINUTES. Recovery without a code is reset-admin-2fa.ts.
 */
const TWO_FACTOR_MANAGE_PATHS = new Set([
  "/two-factor/get-totp-uri",
  "/two-factor/generate-backup-codes",
  "/two-factor/disable",
  "/two-factor/enable",
]);
const TWO_FACTOR_MANAGE_MINUTES = 15;

/**
 * Step-up codes on a signed-in session, counted per account on the plugin's
 * own two_factor columns and with its sign-in budget: 10 tries in a row
 * without a right code lock the account's codes for 15 minutes, and the third
 * lock within 24 hours keeps them locked until reset-admin-2fa.ts (which
 * deletes the row, and the lock with it). The admin is emailed at each lock.
 *
 * This lock is the step-up's only brake. The plugin counts only sign-in
 * challenges, and the step-up runs as a server action calling auth.api, which
 * Better Auth's HTTP rate limit never sees. Each try is counted before its
 * code is checked (claimStepUpTry, one statement), so codes sent all at once
 * can't slip past the lock; a right code clears the count.
 */
const STEP_UP_MAX_TRIES = 10;
const STEP_UP_LOCK_MINUTES = 15;
const STEP_UP_LOCKS_BEFORE_HOLD = 3;
const STEP_UP_LOCK_WINDOW_HOURS = 24;
/** "Locked until reset": a lock time no clock reaches. */
const LOCKED_UNTIL_RESET = new Date("9999-12-31T00:00:00.000Z");

type StepUpSession = {
  session: { twoFactorVerifiedAt?: Date | string | null };
  user: {
    id: string;
    email: string;
    name: string;
    firstName?: unknown;
    twoFactorEnabled?: boolean | null;
  };
};

/** The try count each step-up request claimed (beforeAuthHook), for its after hook. Keyed by the request's auth context. */
const stepUpTries = new WeakMap<object, number>();

/** The user behind a signed-in session that has two-factor on, else null. */
function enrolledUserId(current: StepUpSession | null | undefined): string | null {
  return current?.session && current.user.twoFactorEnabled ? current.user.id : null;
}

/** Whether this session passed the step-up within the last `minutes`. */
function passedStepUpWithin(current: StepUpSession, now: Date, minutes: number): boolean {
  const stamp = current.session.twoFactorVerifiedAt;
  if (!stamp) return false;
  const age = now.getTime() - new Date(stamp).getTime();
  return Number.isFinite(age) && age <= minutes * 60_000;
}

/**
 * Counts one step-up try before its code is checked, in one statement: the
 * try number, or why the codes are locked. The STEP_UP_MAX_TRIES-th try in a
 * row sets the lock as it starts (a right code clears it again), and an
 * expired lock starts the count over, as the plugin does. With no two_factor
 * row there's nothing to count, and the plugin answers.
 */
async function claimStepUpTry(
  userId: string
): Promise<{ ok: true; tries: number } | { ok: false; held: boolean }> {
  const expired = sql`(${twoFactors.lockedUntil} IS NOT NULL AND ${twoFactors.lockedUntil} <= now())`;
  const tries = sql`(CASE WHEN ${expired} THEN 1 ELSE ${twoFactors.failedVerificationCount} + 1 END)`;
  const [claimed] = await db
    .update(twoFactors)
    .set({
      failedVerificationCount: tries,
      lockedUntil: sql`CASE WHEN ${tries} >= ${STEP_UP_MAX_TRIES}
        THEN now() + make_interval(mins => ${STEP_UP_LOCK_MINUTES}::int)
        WHEN ${expired} THEN NULL ELSE ${twoFactors.lockedUntil} END`,
    })
    .where(
      and(
        eq(twoFactors.userId, userId),
        or(isNull(twoFactors.lockedUntil), lte(twoFactors.lockedUntil, sql`now()`))
      )
    )
    .returning({ tries: twoFactors.failedVerificationCount });
  if (claimed) return { ok: true, tries: claimed.tries };
  const [row] = await db
    .select({ lockedUntil: twoFactors.lockedUntil })
    .from(twoFactors)
    .where(eq(twoFactors.userId, userId))
    .limit(1);
  if (!row?.lockedUntil) return { ok: true, tries: 0 };
  return { ok: false, held: row.lockedUntil >= LOCKED_UNTIL_RESET };
}

/** The answer to a step-up try while the codes are locked. */
function stepUpLockedError(held: boolean): APIError {
  return new APIError("TOO_MANY_REQUESTS", {
    code: "ACCOUNT_TEMPORARILY_LOCKED",
    message: held
      ? "Too many wrong codes. Your codes are locked until the team resets your two-factor."
      : `Too many wrong codes. Try again in ${STEP_UP_LOCK_MINUTES} minutes.`,
  });
}

/**
 * A wrong code just locked the account's codes: note the lock (one row per
 * lock in Better Auth's verification table, kept STEP_UP_LOCK_WINDOW_HOURS),
 * and on the STEP_UP_LOCKS_BEFORE_HOLD-th in that window keep the codes
 * locked until reset-admin-2fa.ts. One small transaction. Whether the codes
 * are now held.
 */
async function recordStepUpLock(userId: string): Promise<boolean> {
  const identifier = `two-factor-lock:${userId}`;
  const now = new Date();
  try {
    return await inTransaction(async (tx) => {
      await tx.insert(authVerifications).values({
        identifier,
        value: "locked",
        expiresAt: new Date(now.getTime() + STEP_UP_LOCK_WINDOW_HOURS * 3_600_000),
      });
      const [recent] = await tx
        .select({ locks: count() })
        .from(authVerifications)
        .where(
          and(eq(authVerifications.identifier, identifier), gt(authVerifications.expiresAt, now))
        );
      if ((recent?.locks ?? 0) < STEP_UP_LOCKS_BEFORE_HOLD) return false;
      await tx
        .update(twoFactors)
        .set({ lockedUntil: LOCKED_UNTIL_RESET })
        .where(eq(twoFactors.userId, userId));
      // The hold outlasts these rows; clearing them lets a fresh setup start from zero.
      await tx.delete(authVerifications).where(eq(authVerifications.identifier, identifier));
      return true;
    });
  } catch (error) {
    console.error("Recording a two-factor lock failed:", error);
    return false;
  }
}

/** Emails the person about a change to their own two-factor. Never a code or a secret. */
function sendTwoFactorNotice(
  user: StepUpSession["user"],
  change: TemplateData["auth.two_factor_notice"]["change"],
  lockedMinutes?: number | null
): void {
  sendAuthEmail(
    "auth.two_factor_notice",
    { address: user.email, name: user.name },
    { name: firstNameOf(user), change, lockedMinutes: lockedMinutes ?? null },
    user.id
  );
}

/** What a successful call on this path changed about the signed-in account's two-factor, if anything. */
function twoFactorChange(
  path: string,
  current: StepUpSession
): "on" | "off" | "backup_codes" | null {
  if (path === "/two-factor/disable") return "off";
  if (path === "/two-factor/generate-backup-codes") return "backup_codes";
  // The first right code from the app is what turns two-factor on.
  if (path === "/two-factor/verify-totp" && !current.user.twoFactorEnabled) return "on";
  return null;
}

/** A passed step-up starts the count again. */
async function resetStepUpFailures(userId: string): Promise<void> {
  try {
    await db
      .update(twoFactors)
      .set({ failedVerificationCount: 0, lockedUntil: null })
      .where(eq(twoFactors.userId, userId));
  } catch (error) {
    console.error("Clearing the two-factor failure count failed:", error);
  }
}

/** The plugin's answer to a wrong TOTP or backup code (other errors aren't guesses). */
function isWrongCode(error: APIError): boolean {
  const code = (error.body as { code?: unknown } | undefined)?.code;
  return code === "INVALID_CODE" || code === "INVALID_BACKUP_CODE";
}

/**
 * Admin-plugin endpoints a session whose admin step-up is pending may still
 * call: ending an impersonation, and asking what a role allows.
 */
const ADMIN_PLUGIN_OPEN_PATHS = new Set(["/admin/stop-impersonating", "/admin/has-permission"]);

/**
 * The admin plugin's own endpoints (/admin/create-user, set-role,
 * impersonate-user, set-user-password, update-user, ...) check only the
 * session's role. Over HTTP they're all off (disabledPaths), so only the
 * server's own auth.api calls reach them (features/users, behind assertCan,
 * so stamped). This stays as a second guard on those calls, and on any path
 * a Better Auth upgrade adds before disabledPaths lists it: with
 * REQUIRE_ADMIN_2FA=1 the session behind the call must have passed the
 * step-up in the last 12 hours, as the admin door requires (section 9).
 */
async function refuseAdminPluginWithoutStepUp(
  ctx: Parameters<typeof getSessionFromCtx>[0]
): Promise<void> {
  if (process.env.REQUIRE_ADMIN_2FA !== "1") return;
  const current = await getSessionFromCtx<
    StepUpSession["user"] & { role?: string | null },
    StepUpSession["session"]
  >(ctx);
  if (!current || !parseRoles(current.user.role).includes("admin")) return;
  if (current.user.twoFactorEnabled && stepUpStillValid(current.session.twoFactorVerifiedAt))
    return;
  throw new APIError("FORBIDDEN", {
    code: "TWO_FACTOR_STEP_UP_REQUIRED",
    message: "Enter a code from your authenticator app first.",
  });
}

/** The KOS Yachts iPhone app's scheme (app.json `scheme`; docs/MOBILE.md). */
const MOBILE_APP_SCHEME = "kosyachts";

/**
 * The iPhone app's origin. The app sends it as its Origin header, which React
 * Native may set and a browser can't, so requests carrying its session cookie
 * (sign-out, the two-factor step) pass the origin check. Better Auth's
 * @better-auth/expo server plugin isn't used: its peers would move Better
 * Auth's own packages, its OAuth proxy endpoint redirects to any https
 * address, and the origin is all the app needs.
 */
const MOBILE_APP_ORIGIN = `${MOBILE_APP_SCHEME}://`;

/** Where a request asks to be sent afterwards: the addresses Better Auth checks against trustedOrigins. */
const REDIRECT_FIELDS = [
  "callbackURL",
  "redirectTo",
  "errorCallbackURL",
  "newUserCallbackURL",
] as const;

/**
 * Whether a request asks to be sent to the iPhone app afterwards. Better Auth
 * checks redirects against the same trustedOrigins as the Origin header, so
 * trusting the app's origin would also let a password reset asked for with
 * redirectTo "kosyachts://…" put its token on an app address, for whatever app
 * answers it on the phone that opens the email. The app never asks for a
 * redirect (it signs in by code or password), so none may point there. The
 * scheme is read as Better Auth reads it: up to the first colon, any case.
 */
export function redirectsToMobileApp(request: { body?: unknown; query?: unknown }): boolean {
  const sources = [request.body, request.query].filter(
    (source): source is Record<string, unknown> => typeof source === "object" && source !== null
  );
  return sources.some((source) =>
    REDIRECT_FIELDS.some((field) => {
      const url = source[field];
      if (typeof url !== "string") return false;
      const colon = url.indexOf(":");
      return colon > 0 && url.slice(0, colon).toLowerCase() === MOBILE_APP_SCHEME;
    })
  );
}

/**
 * Runs before every auth endpoint.
 * - No request may ask to be sent to the iPhone app's address afterwards
 *   (redirectsToMobileApp).
 * - An email is confirmed only by a code typed while signed in as that
 *   account; every email link is refused (confirmByCodeOnly).
 * - A confirmed account approves an email change with a code from its
 *   current address first (approveEmailChangeFirst): the first ask answers
 *   { success: true, currentEmailCodeSent: true } and sends nothing to the
 *   new address.
 * - The admin plugin's endpoints need a passed step-up (refuseAdminPluginWithoutStepUp).
 * - For an account with two-factor on, signed in (a sign-in challenge has no
 *   session yet, and the plugin guards that itself; an account still
 *   enrolling has nothing to protect): a step-up code counts as a try before
 *   it's checked and is refused while the account's codes are locked, and
 *   managing the second factor needs a recent step-up on this session.
 */
export const beforeAuthHook = createAuthMiddleware(async (ctx) => {
  if (redirectsToMobileApp(ctx)) {
    throw new APIError("FORBIDDEN", {
      code: "INVALID_REDIRECT_URL",
      message: "Invalid redirect URL",
    });
  }
  if (await confirmByCodeOnly(ctx)) return;
  if (ctx.path === EMAIL_CHANGE_REQUEST_PATH) {
    if (await approveEmailChangeFirst(ctx)) {
      return ctx.json({ success: true, currentEmailCodeSent: true });
    }
    return;
  }
  if (ctx.path?.startsWith("/admin/") && !ADMIN_PLUGIN_OPEN_PATHS.has(ctx.path)) {
    await refuseAdminPluginWithoutStepUp(ctx);
    return;
  }
  const verifying = TWO_FACTOR_VERIFY_PATHS.has(ctx.path ?? "");
  const managing = TWO_FACTOR_MANAGE_PATHS.has(ctx.path ?? "");
  if (!verifying && !managing) return;
  const current = await getSessionFromCtx<StepUpSession["user"], StepUpSession["session"]>(ctx);
  const userId = enrolledUserId(current);
  if (!current || !userId) return;
  const now = new Date();
  if (verifying) {
    const claim = await claimStepUpTry(userId);
    if (!claim.ok) throw stepUpLockedError(claim.held);
    stepUpTries.set(ctx.context, claim.tries);
    return;
  }
  if (!passedStepUpWithin(current, now, TWO_FACTOR_MANAGE_MINUTES)) {
    throw new APIError("FORBIDDEN", {
      code: "TWO_FACTOR_STEP_UP_REQUIRED",
      message: "Enter a code from your authenticator app first.",
    });
  }
});

/**
 * Runs after every auth endpoint, once its response is known:
 * - any new session for a verified email links the customer, which covers a
 *   code sign-in that just proved an existing account's email (its phone
 *   flag was settled in the same write, user.update.before);
 * - turning two-factor on or off and making new backup codes email the
 *   account (the server actions' auth.api calls run these hooks too);
 * - a step-up code on a signed-in, enrolled account: a right one clears the
 *   count; a wrong one that used the last try records the lock (which may
 *   hold the codes until reset) and emails the account;
 * - a passed two-factor check stamps session.two_factor_verified_at on the
 *   session it leaves signed in (a new one after a sign-in challenge or
 *   enrolment; the current one after a step-up).
 */
const afterAuthHook = createAuthMiddleware(async (ctx) => {
  // A new session, even one that ends in a redirect (Google's callback), may link.
  const fresh = ctx.context.newSession;
  if (fresh?.user.emailVerified) await linkCustomer(fresh.user.id);

  if (!ctx.path) return;
  const returned = ctx.context.returned;
  // The session the request came with (read by the hook above or the plugin).
  const current = ctx.context.session as StepUpSession | null;
  const succeeded = returned !== undefined && !isAPIError(returned);
  const change = succeeded && current?.user ? twoFactorChange(ctx.path, current) : null;
  if (current && change) sendTwoFactorNotice(current.user, change);

  if (!TWO_FACTOR_VERIFY_PATHS.has(ctx.path)) return;
  const stepUpUserId = enrolledUserId(current);
  if (isAPIError(returned)) {
    const usedLastTry = (stepUpTries.get(ctx.context) ?? 0) >= STEP_UP_MAX_TRIES;
    if (current && stepUpUserId && isWrongCode(returned) && usedLastTry) {
      const held = await recordStepUpLock(stepUpUserId);
      sendTwoFactorNotice(current.user, "locked", held ? null : STEP_UP_LOCK_MINUTES);
    }
    return;
  }
  if (!returned || returned instanceof Response) return;
  if (stepUpUserId) await resetStepUpFailures(stepUpUserId);
  const token =
    fresh?.session.token ??
    (typeof (returned as { token?: unknown }).token === "string"
      ? (returned as { token: string }).token
      : null);
  if (!token) return;
  try {
    await ctx.context.internalAdapter.updateSession(token, { twoFactorVerifiedAt: new Date() });
  } catch (error) {
    console.error("Stamping the two-factor check on the session failed:", error);
  }
});

const options = {
  appName: "KOS Yachts",
  baseURL,
  secret: authSecret(),
  trustedOrigins: [
    baseURL,
    "https://kosyachts.com",
    "https://www.kosyachts.com",
    MOBILE_APP_ORIGIN,
  ],
  disabledPaths: [
    // Every endpoint of Better Auth's admin plugin (its 15 in 1.7.7). Over HTTP
    // they'd skip the app's rules and history: the delete guard, role history
    // and the broker row, un-confirming a changed email, who acted as whom.
    // Staff changes go through features/users, which calls them on the server
    // (auth.api.*); Better Auth checks disabledPaths only in its HTTP router,
    // so those calls keep working. auth.test.ts fails if an upgrade adds an
    // /admin/ endpoint that isn't listed here.
    "/admin/set-role",
    "/admin/get-user",
    "/admin/create-user",
    "/admin/update-user",
    "/admin/list-users",
    "/admin/list-user-sessions",
    "/admin/unban-user",
    "/admin/ban-user",
    "/admin/impersonate-user",
    "/admin/stop-impersonating",
    "/admin/revoke-user-session",
    "/admin/revoke-user-sessions",
    "/admin/remove-user",
    "/admin/set-user-password",
    "/admin/has-permission",
    // Profile edits go through our own actions (features/profile/actions), which
    // reset a changed email's or phone's verified flag. Better Auth's generic
    // update endpoint wouldn't, so it's off.
    "/update-user",
    // The email-code plugin's password reset: the reset link below does it.
    // (Its email change by code is on: EMAIL_CHANGE_REQUEST_PATH, above.)
    "/email-otp/request-password-reset",
    "/forget-password/email-otp",
    "/email-otp/reset-password",
    // The public "send the confirm link again", which answered anyone without a
    // session. An email is confirmed by a code now (beforeAuthHook), so nothing
    // in the app asks for that link.
    "/send-verification-email",
    // The email change by link, whose last link worked for whoever opened it.
    // The profile changes the email by code (emailOTP's change-email). Off on
    // the server too: user.changeEmail isn't enabled and there's no
    // sendVerificationEmail, so auth.api.changeEmail refuses.
    "/change-email",
  ],

  database: drizzleAdapter(db, {
    provider: "pg",
    // Better Auth runs its multi-step writes (sign-up, a new Google login,
    // linking an account) in one transaction, and our database hooks after it.
    transaction: true,
    // Keyed by Better Auth model name.
    schema: {
      user: users,
      session: sessions,
      account: accounts,
      verification: authVerifications,
      rateLimit: rateLimits,
      twoFactor: twoFactors,
    },
  }),

  advanced: {
    database: { generateId: "uuid" },
    ipAddress: { ipAddressHeaders: ["x-vercel-forwarded-for", "x-forwarded-for"] },
  },

  user: {
    fields: { image: "profileImage" },
    additionalFields: {
      firstName: { type: "string", required: false },
      lastName: { type: "string", required: false },
      phoneNumber: { type: "string", required: false },
      phoneVerified: { type: "boolean", required: false, defaultValue: false, input: false },
      username: { type: "string", required: false, input: false, returned: false },
    },
    // No changeEmail here: Better Auth's link-based change is off. The profile
    // changes the email by code (emailOTP's changeEmail, EMAIL_CHANGE_REQUEST_PATH).
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7, // a week, refreshed daily while in use
    updateAge: 60 * 60 * 24,
    // No cookie cache: every request reads the session row, so sign-outs,
    // bans and role changes apply immediately.
    additionalFields: {
      // When this session last passed the admin two-factor step-up (afterAuthHook).
      twoFactorVerifiedAt: { type: "date", required: false, input: false },
    },
  },

  account: {
    accountLinking: {
      enabled: true,
      // Google proves the email, so signing in with Google links to an
      // existing account with that email, but only once that account's own
      // email is verified. Otherwise anyone could pre-register someone's
      // email with a password and wait for them to arrive through Google.
      // Unverified accounts sign in with their password and connect Google
      // from Account settings.
      trustedProviders: ["google"],
    },
  },

  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    minPasswordLength: 8,
    // Passwords carried over from before Better Auth are bcrypt hashes, so
    // bcrypt stays the format for new ones too.
    password: {
      hash: (password) => hash(password, 10),
      verify: ({ hash: stored, password }) => compare(password, stored),
    },
    revokeSessionsOnPasswordReset: true,
    // An account an admin created has no password yet: this link is its
    // invitation to choose one. Both cases use the reset template; with no
    // password on the account it reads "Set up your KOS Yachts account".
    sendResetPassword: async ({ user, url }) => {
      const [credential] = await db
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.userId, user.id), eq(accounts.providerId, "credential")))
        .limit(1);
      logLinkInDevelopment(credential ? "password reset" : "account setup", user.email, url);
      sendAuthEmail(
        "auth.reset_password",
        { address: user.email, name: user.name },
        {
          name: firstNameOf(user),
          url,
          accountSetup: !credential,
        },
        user.id
      );
    },
    // The reset link went to their inbox, so finishing it proves the email:
    // mark it verified (an admin-created account's first sign-in) and link
    // the customer with that email. That's a confirmation from outside the
    // account, so the phone stops counting as verified in the same write
    // (EMAIL_PROOF_PATHS).
    onPasswordReset: async ({ user }) => {
      if (user.emailVerified) return;
      await db
        .update(users)
        .set({ emailVerified: true, phoneVerified: false })
        .where(eq(users.id, user.id));
      await linkCustomer(user.id);
    },
  },

  // An email is confirmed by a code typed while signed in (VerifyEmailStep),
  // and changed by codes typed in the profile, never by a link: see
  // confirmByCodeOnly and EMAIL_CHANGE_REQUEST_PATH.
  emailVerification: {
    // No "Confirm my email" link after a password sign-up: the sign-up form
    // shows the code step instead.
    sendOnSignUp: false,
    // Off. It only ever applied to a confirm link (refused now) and to the
    // code, where it swapped the signed-in session for a new one, leaving the
    // old one behind and dropping an admin's step-up stamp. The code is typed
    // signed in as the account, so that session carries on.
    autoSignInAfterVerification: false,
    // No sendVerificationEmail: nothing sends a confirm link any more. Without
    // it Better Auth sends none (sign-up, a Google sign-in with an unconfirmed
    // address) and refuses its link-based email change.
    //
    // A newly proven email links the customer with it: a confirm code, and an
    // email change's new address (emailOTP's change-email calls this too). A
    // customer linked already takes the new address, unless another customer
    // has it (linkCustomerToUser). Its phone flag was settled in the same
    // write (user.update.before).
    afterEmailVerification: async (user) => {
      await linkCustomer(user.id);
    },
  },

  socialProviders: {
    google: {
      clientId: process.env.AUTH_GOOGLE_ID!,
      clientSecret: process.env.AUTH_GOOGLE_SECRET!,
      mapProfileToUser: (profile) => ({
        firstName: profile.given_name ?? null,
        lastName: profile.family_name ?? null,
      }),
    },
  },

  rateLimit: {
    enabled: true,
    storage: "database",
    customRules: {
      // Read on every page load; counting it would mean a write per page.
      "/get-session": false,
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60 * 60, max: 5 },
      "/request-password-reset": { window: 10 * 60, max: 3 },
      // Email codes: 3 sent per 10 minutes, and room for the 5 tries a code allows.
      "/email-otp/send-verification-otp": { window: 10 * 60, max: 3 },
      "/sign-in/email-otp": { window: 10 * 60, max: SIGN_IN_CODE_TRIES },
      "/email-otp/check-verification-otp": { window: 10 * 60, max: SIGN_IN_CODE_TRIES },
      "/email-otp/verify-email": { window: 10 * 60, max: SIGN_IN_CODE_TRIES },
      // The email change (the plugin's default is 3): asking for it sends the
      // current address's approval code, the same path takes that code (its
      // tries), then sends the new address's; the change takes that one.
      "/email-otp/request-email-change": { window: 10 * 60, max: SIGN_IN_CODE_TRIES },
      "/email-otp/change-email": { window: 10 * 60, max: SIGN_IN_CODE_TRIES },
      // Two-factor codes sent over HTTP, such as a password sign-in's challenge
      // from the browser (the plugin's default is 3 per 10 seconds). The admin
      // step-up form runs as a server action calling auth.api, which these
      // limits never count; its brake is the per-account lock (claimStepUpTry),
      // which a spread of addresses can't get round either.
      "/two-factor/verify-totp": { window: 10 * 60, max: 5 },
      "/two-factor/verify-backup-code": { window: 10 * 60, max: 5 },
    },
  },

  hooks: { before: beforeAuthHook, after: afterAuthHook },

  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const record = user as typeof user & {
            firstName?: string | null;
            lastName?: string | null;
            phoneNumber?: string | null;
          };
          const [first, ...rest] = (record.name ?? "").trim().split(/\s+/);
          const firstName = record.firstName?.trim() || first || null;
          const lastName = record.lastName?.trim() || rest.join(" ") || null;
          return {
            data: {
              ...record,
              email: record.email.toLowerCase(),
              firstName,
              lastName,
              name: displayName(firstName, lastName, record.email),
              phoneNumber: record.phoneNumber ? formatPhoneNumberE164(record.phoneNumber) : null,
              username: makeUsername(record.email),
            },
          };
        },
        after: async (user) => {
          // Google and email-code sign-ups arrive verified: link the customer with that email.
          if (user.emailVerified) await linkCustomer(user.id);
        },
      },
      // An email confirmed from outside the account: the phone stops counting
      // as verified in the same write (EMAIL_PROOF_PATHS).
      update: { before: forgetPhoneWhenProvenFromOutside },
    },
    account: {
      // Update runs on every Google sign-in too (Better Auth refreshes the tokens).
      create: { after: fillMissingPhotoFromGoogle },
      update: { after: fillMissingPhotoFromGoogle },
    },
  },

  plugins: [
    admin({ ac, roles, defaultRole: DEFAULT_ROLE, adminRoles: ["admin"] }),
    phoneBookingPlugin(),
    // Sign in (or sign up: booking needs an account) with a code sent by email.
    emailOTP({
      otpLength: 6,
      expiresIn: SIGN_IN_CODE_MINUTES * 60,
      allowedAttempts: SIGN_IN_CODE_TRIES,
      storeOTP: "hashed",
      disableSignUp: false,
      rateLimit: { window: 10 * 60, max: 3 },
      // The profile's email change: a code to the new address, typed in the
      // signed-in profile. verifyCurrentEmail stays off: beforeAuthHook asks a
      // confirmed account (only) for a code from its current address first
      // (the comment over EMAIL_CHANGE_REQUEST_PATH says why).
      changeEmail: { enabled: true, verifyCurrentEmail: false },
      // The email says what the code is for: signing in; confirming the
      // signed-in account's email (asked for only signed in as it,
      // beforeAuthHook); or making the new address of an email change the
      // account's (to that address). The password-reset code belongs to
      // endpoints that are off (disabledPaths), so it's never sent. (The
      // current address's approval code is sent by sendApprovalCode.)
      sendVerificationOTP: async ({ email, otp, type }) => {
        const purpose = CODE_PURPOSES[type];
        if (!purpose) {
          console.info(`[auth] a ${type} code was asked for; that flow is off, nothing sent`);
          return;
        }
        logCodeInDevelopment(CODE_LOG_KINDS[purpose], email, otp);
        sendAuthEmail(
          "auth.sign_in_code",
          { address: email },
          {
            code: otp,
            expiresInMinutes: SIGN_IN_CODE_MINUTES,
            purpose,
          }
        );
      },
    }),
    // Admin two-factor (rule 13.2): TOTP plus backup codes. A password
    // sign-in of an enrolled account is challenged by the plugin itself;
    // every other sign-in meets the step-up at the admin door.
    twoFactor({
      issuer: "KOS Yachts",
      // Admins who sign in with Google or a code have no password to confirm
      // with. A password isn't the guard anyway: once enrolled, showing,
      // replacing or removing the factor needs a recent step-up (beforeAuthHook).
      allowPasswordless: true,
    }),
    haveIBeenPwned({
      customPasswordCompromisedMessage:
        "That password has appeared in a data breach. Please choose a different one.",
    }),
    lastLoginMethod(),
  ],
} satisfies BetterAuthOptions;

export const auth = betterAuth({
  ...options,
  plugins: [
    ...options.plugins,
    customSession(
      async ({ user, session }) => ({
        user: toSessionUser(user, await hasMembership(user.id)),
        session,
      }),
      options
    ),
    // Must stay last: lets server actions set the session cookie.
    nextCookies(),
  ],
});
