import { DEACTIVATED_CODE, DEACTIVATED_MESSAGE } from "./deactivated";
import { NOT_A_BROWSER_CODE, NOT_A_BROWSER_MESSAGE } from "./not-a-browser";

/**
 * What to tell the person for a Better Auth error, by its code, never its
 * text. Plain functions, so the browser's calls (client/email-auth.ts,
 * client/email-code.ts) and the server's (the owner invite's sign-in) share
 * them.
 */

export type AuthError = { code?: string; message?: string; status: number };

/** A password sign-in or sign-up's error. */
export function authErrorMessage(error: AuthError, fallback: string): string {
  if (error.status === 429) return "Too many attempts. Please wait a minute and try again.";
  switch (error.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "That email and password don't match.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "An account with this email already exists. Sign in instead.";
    case DEACTIVATED_CODE:
      return DEACTIVATED_MESSAGE;
    default:
      return error.message || fallback;
  }
}

/** An emailed code's error. */
export function codeErrorMessage(error: AuthError, fallback: string): string {
  if (error.status === 429)
    return "Too many tries. Please wait a few minutes, then ask for a new code.";
  switch (error.code) {
    case "INVALID_OTP":
      return "That code isn't right. Check the email and try again.";
    case "OTP_EXPIRED":
      return "That code has expired. Ask for a new one.";
    case "TOO_MANY_ATTEMPTS":
      return "Too many wrong codes. Ask for a new one.";
    case "INVALID_EMAIL":
      return "That email doesn't look right.";
    case DEACTIVATED_CODE:
      return DEACTIVATED_MESSAGE;
    case NOT_A_BROWSER_CODE:
      return NOT_A_BROWSER_MESSAGE;
    default:
      return error.message || fallback;
  }
}
