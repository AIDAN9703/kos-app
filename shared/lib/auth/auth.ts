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
import { and, eq, isNull, lte, or, sql } from "drizzle-orm";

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
import { runUseCase } from "@/shared/lib/use-case";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { formatPhoneNumberE164 } from "@/shared/lib/utils/general-utils";
import { systemActor } from "./actor";
import { ac, roles, DEFAULT_ROLE, parseRoles } from "./permissions";
import { phoneBookingPlugin } from "./phone-booking-plugin";
import { displayName, toSessionUser } from "./session-user";

/**
 * The one authentication setup for the whole app: email + password, Google,
 * a code by email (sign-in and sign-up), texted codes in the booking flow,
 * admin two-factor (TOTP and backup codes), roles, and the signed-in session.
 *
 * Server code reads the session through shared/lib/utils/auth-utils.ts;
 * browser code through shared/lib/auth/auth-client.ts.
 *
 * Account emails leave through features/messaging (sendNow), which writes a
 * message row and applies the outside-production delivery rules. A verified
 * email links the person's customer record (linkCustomerToUser) from the hooks
 * below; Better Auth runs its database after-hooks once its transaction has
 * committed, so each link is its own transaction.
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

/** Local development only: print sign-in codes, which off production go to Resend's test inbox (never in production). */
function logCodeInDevelopment(email: string, code: string) {
  if (process.env.NODE_ENV === "development")
    console.info(`[auth] sign-in code for ${email}: ${code}`);
}

/**
 * Sends an account email without making the request wait for it (no timing
 * hint about whether an account exists), kept alive past the response on
 * Vercel (waitUntil).
 */
function sendAuthEmail<T extends TemplateName>(
  template: T,
  to: { address: string; name?: string | null },
  data: TemplateData[T]
): void {
  waitUntil(
    sendNow({ channel: "EMAIL", template, data, to, audience: "auth", links: {} })
      .then((sent) => {
        if (!sent) console.error(`[auth] ${template} to ${to.address} was not sent`);
      })
      .catch((error) => console.error(`[auth] ${template} to ${to.address} failed:`, error))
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
 * Wrong step-up codes on a signed-in session, counted per account on the
 * plugin's own two_factor counter and with its sign-in budget: 10 wrong codes
 * in a row lock the account's codes for 15 minutes. The plugin counts only
 * sign-in challenges, never the step-up.
 */
const STEP_UP_MAX_FAILURES = 10;
const STEP_UP_LOCK_MINUTES = 15;

type StepUpSession = {
  session: { twoFactorVerifiedAt?: Date | string | null };
  user: { id: string; twoFactorEnabled?: boolean | null };
};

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

/** Whether the account's codes are locked now. An expired lock is cleared, as the plugin does. */
async function stepUpLocked(userId: string, now: Date): Promise<boolean> {
  const [row] = await db
    .select({ lockedUntil: twoFactors.lockedUntil })
    .from(twoFactors)
    .where(eq(twoFactors.userId, userId))
    .limit(1);
  if (!row?.lockedUntil) return false;
  if (row.lockedUntil > now) return true;
  await db
    .update(twoFactors)
    .set({ failedVerificationCount: 0, lockedUntil: null })
    .where(and(eq(twoFactors.userId, userId), lte(twoFactors.lockedUntil, now)));
  return false;
}

/** One more wrong step-up code, in one statement; the STEP_UP_MAX_FAILURES-th locks the codes. */
async function recordStepUpFailure(userId: string): Promise<void> {
  try {
    await db
      .update(twoFactors)
      .set({
        failedVerificationCount: sql`${twoFactors.failedVerificationCount} + 1`,
        lockedUntil: sql`CASE WHEN ${twoFactors.failedVerificationCount} + 1 >= ${STEP_UP_MAX_FAILURES}
          THEN now() + make_interval(mins => ${STEP_UP_LOCK_MINUTES}::int) ELSE ${twoFactors.lockedUntil} END`,
      })
      .where(eq(twoFactors.userId, userId));
  } catch (error) {
    console.error("Counting a wrong two-factor code failed:", error);
  }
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
 * session's role. With REQUIRE_ADMIN_2FA=1 an admin must have passed the
 * step-up on this session first, as the admin door requires (section 9), or
 * a bare session could mint admins or turn two-factor off from the browser.
 * The server's own calls (features/users) come behind assertCan, so stamped.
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
  if (current.user.twoFactorEnabled && current.session.twoFactorVerifiedAt) return;
  throw new APIError("FORBIDDEN", {
    code: "TWO_FACTOR_STEP_UP_REQUIRED",
    message: "Enter a code from your authenticator app first.",
  });
}

/**
 * Runs before every auth endpoint.
 * - The admin plugin's endpoints need a passed step-up (refuseAdminPluginWithoutStepUp).
 * - For an account with two-factor on, signed in (a sign-in challenge has no
 *   session yet, and the plugin guards that itself; an account still
 *   enrolling has nothing to protect): a step-up code is refused while the
 *   account's codes are locked, and managing the second factor needs a recent
 *   step-up on this session.
 */
const beforeAuthHook = createAuthMiddleware(async (ctx) => {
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
    if (await stepUpLocked(userId, now)) {
      throw new APIError("TOO_MANY_REQUESTS", {
        code: "ACCOUNT_TEMPORARILY_LOCKED",
        message: `Too many wrong codes. Try again in ${STEP_UP_LOCK_MINUTES} minutes.`,
      });
    }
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
 *   code sign-in that just proved an existing account's email;
 * - a step-up code on a signed-in, enrolled account is counted: a wrong one
 *   toward the lock, a right one clears the count;
 * - a passed two-factor check stamps session.two_factor_verified_at on the
 *   session it leaves signed in (a new one after a sign-in challenge or
 *   enrolment; the current one after a step-up).
 */
const afterAuthHook = createAuthMiddleware(async (ctx) => {
  // A new session, even one that ends in a redirect (Google's callback), may link.
  const fresh = ctx.context.newSession;
  if (fresh?.user.emailVerified) await linkCustomer(fresh.user.id);

  if (!ctx.path || !TWO_FACTOR_VERIFY_PATHS.has(ctx.path)) return;
  const returned = ctx.context.returned;
  // The session the request came with (read by the hook above or the plugin).
  const stepUpUserId = enrolledUserId(ctx.context.session as StepUpSession | null);
  if (isAPIError(returned)) {
    if (stepUpUserId && isWrongCode(returned)) await recordStepUpFailure(stepUpUserId);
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
  secret: process.env.BETTER_AUTH_SECRET ?? process.env.AUTH_SECRET,
  trustedOrigins: [baseURL, "https://kosyachts.com", "https://www.kosyachts.com"],
  disabledPaths: [
    // Profile edits go through our own actions (features/profile/actions), which
    // reset a changed email's or phone's verified flag. Better Auth's generic
    // update endpoint wouldn't, so it's off.
    "/update-user",
    // The email-code plugin's password reset and email change: the links below
    // already do both, with their own approvals. The code is for signing in.
    "/email-otp/request-password-reset",
    "/forget-password/email-otp",
    "/email-otp/reset-password",
    "/email-otp/request-email-change",
    "/email-otp/change-email",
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
    // The new address is confirmed by email before it replaces the old one;
    // a verified account approves from its current address first.
    changeEmail: {
      enabled: true,
      sendChangeEmailConfirmation: async ({ user, newEmail, url }) => {
        logLinkInDevelopment("email change approval", user.email, url);
        sendAuthEmail(
          "auth.change_email",
          { address: user.email, name: user.name },
          {
            name: firstNameOf(user),
            newEmail,
            url,
          }
        );
      },
    },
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
        }
      );
    },
    // The reset link went to their inbox, so finishing it proves the email:
    // mark it verified (an admin-created account's first sign-in) and link
    // the customer with that email.
    onPasswordReset: async ({ user }) => {
      if (user.emailVerified) return;
      await db.update(users).set({ emailVerified: true }).where(eq(users.id, user.id));
      await linkCustomer(user.id);
    },
  },

  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      logLinkInDevelopment("email verification", user.email, url);
      sendAuthEmail(
        "auth.verify_email",
        { address: user.email, name: user.name },
        {
          name: firstNameOf(user),
          url,
        }
      );
    },
    // A newly proven email links the customer with it.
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
      "/send-verification-email": { window: 10 * 60, max: 3 },
      // Email codes: 3 sent per 10 minutes, and room for the 5 tries a code allows.
      "/email-otp/send-verification-otp": { window: 10 * 60, max: 3 },
      "/sign-in/email-otp": { window: 10 * 60, max: SIGN_IN_CODE_TRIES },
      "/email-otp/check-verification-otp": { window: 10 * 60, max: SIGN_IN_CODE_TRIES },
      "/email-otp/verify-email": { window: 10 * 60, max: SIGN_IN_CODE_TRIES },
      // Two-factor codes, at a sign-in challenge and at the admin step-up (the
      // plugin's default is 3 per 10 seconds), backed by the per-account lock
      // (beforeAuthHook) that a spread of addresses can't get round.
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
      sendVerificationOTP: async ({ email, otp }) => {
        logCodeInDevelopment(email, otp);
        sendAuthEmail(
          "auth.sign_in_code",
          { address: email },
          {
            code: otp,
            expiresInMinutes: SIGN_IN_CODE_MINUTES,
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
