import { betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import {
  admin,
  customSession,
  emailOTP,
  haveIBeenPwned,
  lastLoginMethod,
} from "better-auth/plugins";
import { waitUntil } from "@vercel/functions";
import { compare, hash } from "bcryptjs";
import { and, eq, isNull, or } from "drizzle-orm";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
// zod's v4 email rule, as Better Auth's endpoints check an address (they check it again).
import * as z from "zod/v4";

import { db } from "@/database/client";
import { users, sessions, accounts, authVerifications, rateLimits } from "@/database/schema";
import { DEACTIVATED_MESSAGE } from "@/features/auth/deactivated";
import { NOT_A_BROWSER_CODE, NOT_A_BROWSER_MESSAGE } from "@/features/auth/not-a-browser";
import { loginMarksOf } from "@/features/auth/queries/login-marks.reads";
import { markFirstSignIn } from "@/features/auth/queries/sessions.writes";
import { linkCustomerToUser } from "@/features/customers/use-cases";
import { sendNow } from "@/features/messaging/send";
import type { TemplateData, TemplateName } from "@/features/messaging/templates";
import { hasMembership } from "@/features/owner-accounts/owner-accounts.service";
import { passwordEmailFor, type PasswordEmail } from "@/features/users/sign-in-state";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { formatPhoneNumberE164 } from "@/shared/lib/utils/general-utils";
import { systemActor } from "./actor";
import { authSecret } from "./auth-secret";
import { sentByBot } from "./bot-check";
import { CODES_PER_ADDRESS, codeSendKey, takeSend } from "./code-limit";
import { CODE_SEND_PATH } from "./code-send";
import { ac, roles, DEFAULT_ROLE, parseRoles, PORTAL_ROLES } from "./permissions";
import { phoneBookingPlugin } from "./phone-booking-plugin";
import { displayName, toSessionUser } from "./session-user";

/**
 * The one authentication setup for the whole app: email + password, Google,
 * a code by email (sign-in and sign-up, confirming the signed-in account's
 * email, and changing it: never a link), texted codes in the booking flow,
 * roles, and the signed-in session.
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

/** How each password email's link is named in the development log. */
const PASSWORD_LINK_LOG_KINDS: Record<PasswordEmail, string> = {
  setup: "account setup",
  "choose-password": "first password",
  reset: "password reset",
};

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
const forgetPhoneWhenProvenFromOutside: UserUpdateBefore = async (data, ctx) => {
  if (data.emailVerified !== true || !ctx?.path || !EMAIL_PROOF_PATHS.has(ctx.path)) return;
  const signedIn = ctx.path === "/sign-in/email-otp" ? null : await getSessionFromCtx(ctx);
  if (!confirmedFromOutside(ctx.path, provenEmail(ctx), signedIn?.user.email)) return;
  return { data: { ...data, phoneVerified: false } };
};

type SessionCreateAfter = NonNullable<
  NonNullable<
    NonNullable<NonNullable<BetterAuthOptions["databaseHooks"]>["session"]>["create"]
  >["after"]
>;

/**
 * Better Auth's session.create.after: a login's first sign-in is recorded on
 * it, once (user.first_signed_in_at; features/users/sign-in-state.ts). Every
 * way in makes its session through Better Auth's adapter, which runs this:
 * a password, an email code (sign-up too), Google, a text code (sign-up too,
 * phone-booking-plugin.ts), the set-up link's password and the iPhone app's
 * sign-in. It runs once Better Auth's transaction has committed, so a
 * sign-up's new login is there to mark. A deactivated login gets no session,
 * and a session someone else opened as them (impersonatedBy) isn't their
 * sign-in. Never throws: the sign-in goes on, the failure is logged, and the
 * other marks still count.
 */
export const markFirstSignInHook: SessionCreateAfter = async (session) => {
  if (session.impersonatedBy) return;
  try {
    await inTransaction((tx) => markFirstSignIn(tx, session.userId, new Date()));
  } catch (error) {
    console.error(`[auth] recording user ${session.userId}'s first sign-in failed:`, error);
  }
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

/** The KOS Yachts iPhone app's scheme (app.json `scheme`; docs/MOBILE.md). */
const MOBILE_APP_SCHEME = "kosyachts";

/**
 * The iPhone app's origin. The app sends it as its Origin header, which React
 * Native may set and a browser can't, so requests carrying its session cookie
 * (sign-out) pass the origin check. Better Auth's @better-auth/expo server
 * plugin isn't used: its peers would move Better Auth's own packages, its
 * OAuth proxy endpoint redirects to any https address, and the origin is all
 * the app needs.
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

/** Whether a request carries the iPhone app's Origin (its scheme, read as redirectsToMobileApp reads one). */
export function fromMobileApp(headers: Headers | undefined): boolean {
  const origin = headers?.get("origin") ?? "";
  const colon = origin.indexOf(":");
  return colon > 0 && origin.slice(0, colon).toLowerCase() === MOBILE_APP_SCHEME;
}

/**
 * Who may ask for an emailed code over HTTP (CODE_SEND_PATH), before anything
 * is counted or sent. Programs ask for codes for lists of strangers'
 * addresses, each from its own connection, so no count per caller or per
 * address stops them, and the emails bounce or are marked as spam.
 * - A browser on our pages carries BotID's proof (instrumentation-client.ts).
 *   A request without it, or one BotID calls a bot, is refused: 403
 *   NOT_A_BROWSER, and nothing is sent or counted.
 * - The iPhone app can't carry that proof, and anything can send its Origin.
 *   So through that door only an address that already has a login is sent a
 *   code; any other gets the same answer and no email (true: answered, send
 *   nothing). A new guest signs up on the website until the app has a proof
 *   of its own (docs/MOBILE.md).
 * A call from the server itself (auth.api, no request) isn't checked.
 */
async function answeredWithoutSending(
  ctx: HookContext & { path?: string; body?: unknown; headers?: Headers; request?: Request }
): Promise<boolean> {
  if (ctx.path !== CODE_SEND_PATH || !ctx.request) return false;
  if (!fromMobileApp(ctx.headers)) {
    if (!(await sentByBot())) return false;
    console.info("[auth] a code was asked for by a program, not a browser; nothing sent");
    throw new APIError("FORBIDDEN", { code: NOT_A_BROWSER_CODE, message: NOT_A_BROWSER_MESSAGE });
  }
  const email = (ctx.body as { email?: unknown } | undefined)?.email;
  // Not an address: Better Auth's own answer.
  if (typeof email !== "string" || !z.email().safeParse(email.trim()).success) return false;
  const known = await ctx.context.internalAdapter.findUserByEmail(email.trim().toLowerCase());
  return !known;
}

/** The emailed codes that count toward an address's limit: to sign in, or to confirm the signed-in account's email. */
const COUNTED_CODES: unknown[] = ["sign-in", "email-verification"];

/**
 * 3 emailed codes per address per 10 minutes, sign-in and confirm-email codes
 * alike, whoever asks (code-limit.ts; Better Auth's per-caller limit is the
 * looser backstop in rateLimit below). Only a valid address is counted, and
 * before anything looks it up, so the answer is the same whether or not it
 * has an account. A confirm-email code counts only when it will go, asked
 * for signed in as that address: confirmByCodeOnly refuses the rest and sends
 * nothing, so they mustn't use up the address's codes. The refusal is Better
 * Auth's own 429, words included.
 */
async function limitCodesPerAddress(
  ctx: Parameters<typeof getSessionFromCtx>[0] & { path?: string; body?: unknown }
): Promise<void> {
  if (ctx.path !== CODE_SEND_PATH) return;
  const body = ctx.body as { email?: unknown; type?: unknown } | undefined;
  if (!COUNTED_CODES.includes(body?.type) || typeof body?.email !== "string") return;
  const email = body.email.trim().toLowerCase();
  if (!z.email().safeParse(email).success) return;
  if (
    body.type === "email-verification" &&
    !signedInAs((await getSessionFromCtx(ctx))?.user.email, body.email)
  ) {
    return;
  }
  const sent = await takeSend(ctx.context.adapter, codeSendKey("email", email), CODES_PER_ADDRESS);
  if (!sent.allowed) {
    throw new APIError(
      "TOO_MANY_REQUESTS",
      { message: "Too many requests. Please try again later." },
      { "X-Retry-After": String(sent.retryAfter) }
    );
  }
}

/**
 * Runs before every auth endpoint.
 * - No request may ask to be sent to the iPhone app's address afterwards
 *   (redirectsToMobileApp).
 * - An emailed code is asked for by a browser on our pages, or by the iPhone
 *   app for an address that has a login (answeredWithoutSending).
 * - Emailed codes are limited per address (limitCodesPerAddress), before
 *   the confirm-email check below returns.
 * - An email is confirmed only by a code typed while signed in as that
 *   account; every email link is refused (confirmByCodeOnly).
 * - A confirmed account approves an email change with a code from its
 *   current address first (approveEmailChangeFirst): the first ask answers
 *   { success: true, currentEmailCodeSent: true } and sends nothing to the
 *   new address.
 */
const beforeAuthHook = createAuthMiddleware(async (ctx) => {
  if (redirectsToMobileApp(ctx)) {
    throw new APIError("FORBIDDEN", {
      code: "INVALID_REDIRECT_URL",
      message: "Invalid redirect URL",
    });
  }
  if (await answeredWithoutSending(ctx)) return ctx.json({ success: true });
  await limitCodesPerAddress(ctx);
  if (await confirmByCodeOnly(ctx)) return;
  if (ctx.path === EMAIL_CHANGE_REQUEST_PATH && (await approveEmailChangeFirst(ctx))) {
    return ctx.json({ success: true, currentEmailCodeSent: true });
  }
});

/**
 * Runs after every auth endpoint: any new session for a verified email links
 * the customer, which covers a code sign-in that just proved an existing
 * account's email (its phone flag was settled in the same write,
 * user.update.before).
 */
const afterAuthHook = createAuthMiddleware(async (ctx) => {
  // A new session, even one that ends in a redirect (Google's callback), may link.
  const fresh = ctx.context.newSession;
  if (fresh?.user.emailVerified) await linkCustomer(fresh.user.id);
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
    // Profile edits go through our own actions (features/profile/account.actions.ts), which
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
    },
    // No changeEmail here: Better Auth's link-based change is off. The profile
    // changes the email by code (emailOTP's changeEmail, EMAIL_CHANGE_REQUEST_PATH).
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7, // a week, refreshed daily while in use
    updateAge: 60 * 60 * 24,
    // No cookie cache: every request reads the session row, so sign-outs,
    // bans and role changes apply immediately.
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
    // The password email, chosen when it's sent (features/users/sign-in-state.ts):
    // a login an admin made that hasn't signed in is set up (a code by email
    // signs them in, a password is optional, and it says what they were added
    // as, from their roles now); one that signs in without a password chooses
    // one; one with a password resets it. A deactivated login is sent nothing,
    // and Forgot password answers the same either way.
    sendResetPassword: async ({ user, url }) => {
      const login = user as typeof user & { role?: string | null };
      const marks = await loginMarksOf(db, user.id);
      if (!marks) return;
      const kind = passwordEmailFor(marks);
      if (!kind) {
        console.info(`[auth] user ${user.id} is deactivated: no password email sent`);
        return;
      }
      logLinkInDevelopment(PASSWORD_LINK_LOG_KINDS[kind], user.email, url);
      const name = firstNameOf(user);
      sendAuthEmail(
        "auth.reset_password",
        { address: user.email, name: user.name },
        kind === "setup"
          ? {
              kind,
              name,
              url,
              email: user.email,
              signInUrl: `${baseURL}/sign-in`,
              roles: parseRoles(login.role),
            }
          : { kind, name, url },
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
    // code, where it swapped the signed-in session for a new one and left the
    // old one behind. The code is typed signed in as the account, so that
    // session carries on.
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
      // Email codes: 3 per address per 10 minutes (limitCodesPerAddress). Per
      // caller, a looser backstop with room for an office or a phone carrier
      // that puts many people behind one address: 20 sent, and 30 tries at
      // signing in. Guessing stays bounded per address: 3 codes of 5 tries.
      "/email-otp/send-verification-otp": { window: 10 * 60, max: 20 },
      "/sign-in/email-otp": { window: 10 * 60, max: 30 },
      // Typed signed in (or unused by the app): one code's tries.
      "/email-otp/check-verification-otp": { window: 10 * 60, max: SIGN_IN_CODE_TRIES },
      "/email-otp/verify-email": { window: 10 * 60, max: SIGN_IN_CODE_TRIES },
      // The email change (the plugin's default is 3): asking for it sends the
      // current address's approval code, the same path takes that code (its
      // tries), then sends the new address's; the change takes that one.
      "/email-otp/request-email-change": { window: 10 * 60, max: SIGN_IN_CODE_TRIES },
      "/email-otp/change-email": { window: 10 * 60, max: SIGN_IN_CODE_TRIES },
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
    // A login's first sign-in, any way in. An after hook: a before hook would
    // write outside a sign-up's transaction, before its login is there.
    session: { create: { after: markFirstSignInHook } },
  },

  plugins: [
    // The plugin's admins are the staff (PORTAL_ROLES: admin, super admin, ops, finance,
    // marketing), so a staff login can't be impersonated; each must be one of `roles`. That is
    // all adminRoles does in Better Auth 1.7.7 (only /admin/impersonate-user reads it, and every
    // /admin/ endpoint is off, disabledPaths). What a caller may do through auth.api.* is their
    // own role's statements (hasPermission against `roles`): the department roles hold no
    // set-role, ban, impersonate, delete or set-password. A deactivated (banned) login's
    // refusal keeps Better Auth's code, BANNED_USER, with the one message every way in shows
    // (features/auth/deactivated.ts).
    admin({
      ac,
      roles,
      defaultRole: DEFAULT_ROLE,
      adminRoles: [...PORTAL_ROLES],
      bannedUserMessage: DEACTIVATED_MESSAGE,
    }),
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
