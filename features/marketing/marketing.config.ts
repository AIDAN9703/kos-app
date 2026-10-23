/**
 * Marketing's fixed settings: who campaigns come from, and whether this
 * deployment may push real people to Resend.
 */

export const MARKETING_FROM = "KOS Yachts <marketing@kosyachts.com>";
export const MARKETING_REPLY_TO = "contact@kosyachts.com";

/** The only addresses a non-production deployment pushes to Resend. */
export const TEST_ADDRESS_DOMAIN = "@resend.dev";

/**
 * Production pushes everyone. Local dev and preview deployments push only
 * test addresses (…@resend.dev): Resend's contacts are shared by the whole
 * team, so a dev database full of real people must never reach them.
 */
export function marketingIsProduction(): boolean {
  return process.env.VERCEL_ENV
    ? process.env.VERCEL_ENV === "production"
    : process.env.NODE_ENV === "production";
}
