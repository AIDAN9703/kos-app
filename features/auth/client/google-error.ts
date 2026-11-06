import { DEACTIVATED_MESSAGE, isDeactivatedCode } from "../deactivated";

/**
 * What to say for the ?error= code Better Auth adds to the sign-in page after
 * a failed Google sign-in, or null when there's none. By the code only: the
 * error_description beside it is never shown, since anyone can write a
 * /sign-in link with text in it.
 */
export function googleErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null;
  if (code === "account_not_linked") {
    return "This email already has an account. Sign in with a code by email, then connect Google in Account settings.";
  }
  if (isDeactivatedCode(code)) return DEACTIVATED_MESSAGE;
  return "Google sign-in didn't work. Please try again.";
}
