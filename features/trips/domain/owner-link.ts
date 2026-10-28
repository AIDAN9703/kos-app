import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The owner's answer link, /o/[token] (PORTALS 7.3): no login and no token
 * table. The token is the trip boat's id and an HMAC over what the ask was
 * about: the trip boat, its boat, its owner and owner_asked_at. Asking again
 * changes owner_asked_at, and a swap or an owner move changes the boat or the
 * owner, so every older link stops working. Pure: the secret comes in.
 */

export interface OwnerLinkSeed {
  tripBoatId: string;
  boatId: string;
  ownerAccountId: string;
  /** owner_asked_at: the latest ask, or when a pre-approved owner was told. */
  askedAt: Date;
}

const VERSION = "kos-owner-answer:v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 22 characters of id (16 bytes) and 22 of signature (the first 16 bytes of the HMAC). */
const TOKEN = /^[A-Za-z0-9_-]{44}$/;

function signature(secret: string, s: OwnerLinkSeed): Buffer {
  return createHmac("sha256", secret)
    .update(
      [VERSION, s.tripBoatId, s.boatId, s.ownerAccountId, s.askedAt.toISOString()]
        .join("|")
        .toLowerCase()
    )
    .digest()
    .subarray(0, 16);
}

export function ownerLinkToken(secret: string, seed: OwnerLinkSeed): string {
  if (!UUID.test(seed.tripBoatId)) throw new RangeError("ownerLinkToken: not a trip boat id");
  const id = Buffer.from(seed.tripBoatId.replaceAll("-", ""), "hex").toString("base64url");
  return `${id}${signature(secret, seed).toString("base64url")}`;
}

/** The trip boat a token names, or null when it isn't one of ours. It proves nothing yet. */
export function tripBoatIdOfToken(token: string): string | null {
  if (!TOKEN.test(token)) return null;
  const hex = Buffer.from(token.slice(0, 22), "base64url").toString("hex");
  if (hex.length !== 32) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The token was made for this ask, as the trip boat is now. */
export function ownerLinkMatches(secret: string, token: string, seed: OwnerLinkSeed | null): boolean {
  if (!seed || tripBoatIdOfToken(token) !== seed.tripBoatId.toLowerCase()) return false;
  const given = Buffer.from(token.slice(22), "base64url");
  const expected = signature(secret, seed);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
