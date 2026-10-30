import { authSecret } from "@/shared/lib/auth/auth-secret";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { ownerLinkMatches, ownerLinkToken, type OwnerLinkSeed } from "./domain/owner-link";

/**
 * The answer link's secret and URLs (PORTALS 7.3). OWNER_LINK_SECRET, else the
 * auth secret (authSecret; the HMAC is labelled, so it never doubles as a session key).
 * Off production a fixed development secret stands in when neither is set, so
 * tests and a fresh checkout work; production refuses to sign without one.
 */
function ownerLinkSecret(): string {
  const secret = process.env.OWNER_LINK_SECRET || authSecret();
  if (secret) return secret;
  const production = process.env.VERCEL_ENV
    ? process.env.VERCEL_ENV === "production"
    : process.env.NODE_ENV === "production";
  if (production) throw new Error("OWNER_LINK_SECRET (or BETTER_AUTH_SECRET) is not set");
  return "kos-development-owner-links";
}

/** What a trip boat's link is signed over, or null when no ask or notice went out. */
export function ownerLinkSeed(b: {
  id: string;
  boatId: string;
  ownerAccountId: string;
  ownerAskedAt: Date | null;
}): OwnerLinkSeed | null {
  return b.ownerAskedAt
    ? { tripBoatId: b.id, boatId: b.boatId, ownerAccountId: b.ownerAccountId, askedAt: b.ownerAskedAt }
    : null;
}

/** kosyachts.com/o/<token>: the charter in answer mode, no login. */
export function ownerAnswerUrl(seed: OwnerLinkSeed): string {
  return `${getBaseUrl()}/o/${ownerLinkToken(ownerLinkSecret(), seed)}`;
}

/** The token was made for the trip boat's latest ask, as it is now. */
export function ownerLinkValid(token: string, seed: OwnerLinkSeed | null): boolean {
  return ownerLinkMatches(ownerLinkSecret(), token, seed);
}

/** The owner portal's charter page. */
export function ownerCharterUrl(tripBoatId: string): string {
  return `${getBaseUrl()}/owner/charters/${tripBoatId}`;
}
