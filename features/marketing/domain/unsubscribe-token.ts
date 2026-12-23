import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The token of KOS's own unsubscribe link, /unsubscribe/[token] (rule 14.2): the customer's id and
 * an HMAC of it, like the owner's answer link (features/trips/domain/owner-link.ts). No sign-in and
 * no token table, and it never runs out: an old email's link has to work. Pure: the secret comes in.
 */

const VERSION = "kos-unsubscribe:v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 22 characters of id (16 bytes) and 22 of signature (the first 16 bytes of the HMAC). */
const TOKEN = /^[A-Za-z0-9_-]{44}$/;

export function unsubscribeToken(secret: string, customerId: string): string {
  if (!UUID.test(customerId)) throw new RangeError("unsubscribeToken: not a customer id");
  const id = customerId.toLowerCase();
  const signature = createHmac("sha256", secret).update(`${VERSION}|${id}`).digest();
  return (
    Buffer.from(id.replaceAll("-", ""), "hex").toString("base64url") +
    signature.subarray(0, 16).toString("base64url")
  );
}

/** The customer a token was made for, or null when it isn't one of ours. */
export function customerIdOfToken(secret: string, token: string): string | null {
  if (!TOKEN.test(token)) return null;
  const hex = Buffer.from(token.slice(0, 22), "base64url").toString("hex");
  const id = hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  return timingSafeEqual(Buffer.from(token), Buffer.from(unsubscribeToken(secret, id))) ? id : null;
}
