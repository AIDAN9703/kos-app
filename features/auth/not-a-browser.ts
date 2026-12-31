import { KOS_CONTACT_EMAIL } from "@/features/messaging/templates/draft";

/**
 * What someone is told when a sign-in code was asked for by something that
 * isn't a browser on one of our pages (shared/lib/auth/bot-check.ts): a
 * program working through a list of addresses, mostly. A person can be
 * refused by mistake (a browser that blocks the check), so the words say what
 * to do next. Pure, with no "use client": the server config and the browser
 * forms both read it, and the forms map the code to the words, never the
 * server's text.
 */

/** The refusal's code, on a 403. */
export const NOT_A_BROWSER_CODE = "NOT_A_BROWSER";

export const NOT_A_BROWSER_MESSAGE = `We couldn't send a code from this browser. Refresh the page and try again, or contact us at ${KOS_CONTACT_EMAIL}.`;
