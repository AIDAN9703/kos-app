/**
 * How a login stands, for the password emails (shared/lib/auth/auth.ts's
 * sendResetPassword) and the admin's labels (the person page's ⋯ menu and its
 * "How they sign in" row). Pure.
 *
 * "Never signed in" is read from the login itself. Every way in leaves a
 * mark: a password sign-up or a finished reset makes a password row, Google
 * makes its own row, an email code confirms the email, and a text code needs
 * a confirmed phone. Only a login an admin made (Add person) has none of
 * them, and the first sign-in, whichever way, ends that.
 *
 * A code-only login's mark can be undone later: a new phone isn't confirmed,
 * and an admin's new email for them isn't either. So a session row counts
 * too, as proof of a sign-in. Its absence proves nothing (sessions go on
 * sign-out, a password reset, deactivation and the daily clean-up), so a
 * login like that with no session left reads "never" again.
 */

/** "never": an admin made it and it hasn't signed in; "no-password": it signs in by code or Google. */
export type SignInState = "never" | "no-password" | "password";

/** The marks a login's sign-ins leave. */
export interface LoginMarks {
  /** Its account rows' providers: "credential" (a password), "google", … */
  providers: readonly string[];
  emailVerified: boolean;
  phoneVerified: boolean;
  /** It has a session row now. */
  hasSession: boolean;
}

export function signInState(login: LoginMarks): SignInState {
  if (login.providers.includes("credential")) return "password";
  const marked =
    login.providers.length > 0 || login.emailVerified || login.phoneVerified || login.hasSession;
  return marked ? "no-password" : "never";
}

/**
 * The password email a login is sent, chosen when it goes: "setup" for one an
 * admin made that hasn't signed in (sign in with a code; a password is
 * optional), "choose-password" for one that signs in without a password, and
 * "reset" for one with a password. A deactivated login is sent none.
 */
export type PasswordEmail = "setup" | "choose-password" | "reset";

const EMAIL_FOR: Record<SignInState, PasswordEmail> = {
  never: "setup",
  "no-password": "choose-password",
  password: "reset",
};

export function passwordEmailFor(
  login: LoginMarks & { deactivated: boolean }
): PasswordEmail | null {
  return login.deactivated ? null : EMAIL_FOR[signInState(login)];
}
