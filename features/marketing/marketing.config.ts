/**
 * Marketing's fixed settings: who campaigns come from, and whether this
 * deployment may write to real people.
 */

export { TEST_ADDRESS_DOMAIN } from "./domain/mailable";

export const MARKETING_FROM = "KOS Yachts <marketing@kosyachts.com>";
export const MARKETING_REPLY_TO = "contact@kosyachts.com";

/**
 * The live site, and nothing else: VERCEL_ENV is exactly "production". Off it
 * only test addresses (…@resend.dev) count, sync and get campaigns: Resend's
 * contacts are shared by the whole team, so a dev database full of real
 * people must never reach them. Stricter than isProductionDeployment, which
 * takes a production build on a laptop for the live site.
 */
export function marketingIsProduction(): boolean {
  return process.env.VERCEL_ENV === "production";
}
