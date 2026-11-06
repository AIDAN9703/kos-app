/**
 * How a login stands, for the password emails (shared/lib/auth/auth.ts's
 * sendResetPassword) and the admin's labels (the person page's ⋯ menu and its
 * "How they sign in" row). Pure.
 *
 * "Never signed in" is read from the login itself. Its first sign-in, any
 * way in, is recorded on it (user.first_signed_in_at, written when Better
 * Auth makes the session: auth.ts's markFirstSignInHook) and nothing undoes
 * it. Only a login an admin made (Add person) that hasn't signed in has none.
 *
 * The marks every way in leaves count too, in case that write ever failed:
 * a password sign-up or a finished reset makes a password row, Google makes
 * its own row, an email code confirms the email, and a text code needs a
 * confirmed phone. A code-only login's confirmed email or phone can be
 * undone later (a new phone, an admin's new email), but its first sign-in
 * stays.
 */

/** "never": an admin made it and it hasn't signed in; "no-password": it signs in by code or Google. */
export type SignInState = "never" | "no-password" | "password";

/** The marks a login's sign-ins leave. */
export interface LoginMarks {
  /** Its account rows' providers: "credential" (a password), "google", … */
  providers: readonly string[];
  emailVerified: boolean;
  phoneVerified: boolean;
  /** When it first signed in, any way in (null: not recorded). */
  firstSignedInAt: Date | null;
}

export function signInState(login: LoginMarks): SignInState {
  if (login.providers.includes("credential")) return "password";
  const marked =
    login.firstSignedInAt !== null ||
    login.providers.length > 0 ||
    login.emailVerified ||
    login.phoneVerified;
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
