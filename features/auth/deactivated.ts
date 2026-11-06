import { KOS_CONTACT_EMAIL } from "@/features/messaging/templates/draft";

/**
 * What a deactivated person is told, whichever way they try to sign in: a
 * code by email or text, a password, or Google. Better Auth's admin plugin
 * refuses their session with the code BANNED_USER and this message
 * (bannedUserMessage, shared/lib/auth/auth.ts); every web form maps the code
 * to it, never the server's text. Pure, with no "use client": the server
 * config and the browser forms both read it.
 *
 * Nothing refuses a code up front: it's sent to every address and number, so
 * only whoever reads that inbox or phone learns the account is deactivated.
 */

/** Better Auth's code for a refused, deactivated (banned) login. */
export const DEACTIVATED_CODE = "BANNED_USER";

export const DEACTIVATED_MESSAGE = `This account has been deactivated. If you think that's a mistake, contact us at ${KOS_CONTACT_EMAIL}.`;

/** Whether an auth error's code says the login is deactivated. */
export function isDeactivatedCode(code: unknown): boolean {
  return code === DEACTIVATED_CODE;
}
