/**
 * The signature on boat feed links made before feed versions
 * (`?scope=bookings&boatId=…&token=<hex>`): an HMAC over the scope and boat,
 * keyed by CALENDAR_FEED_SECRET. Those links keep working until the boat's
 * link is replaced.
 */

import crypto from "node:crypto";

const ENV_VAR = "CALENDAR_FEED_SECRET";

function getSecret(): string {
  const secret = process.env[ENV_VAR];
  if (!secret) {
    throw new Error(`${ENV_VAR} is not set: it signs calendar feed links`);
  }
  return secret;
}

export function verifyLegacyBoatToken(boatId: string, token: string): boolean {
  if (!token) return false;
  const expected = crypto
    .createHmac("sha256", getSecret())
    .update(`scope=bookings&boatId=${boatId}`)
    .digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(token, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
