import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import { authSecret } from "./auth-secret";

/**
 * Short-lived signed proofs for the booking flow's texted-code sign-in. The
 * code is checked once, with Twilio (verifyPhoneCodeFlow in
 * features/auth/use-cases); what happens next carries one of these instead
 * of the code:
 *
 * - sign-in: "this account has proven it owns this number" (5 minutes)
 * - sign-up: "someone just proved they own this number" (15 minutes, long
 *   enough to type their name and email). It carries a random id, so the
 *   sign-up step can spend it once (completePhoneSignUpFlow).
 *
 * Each proof names its purpose, so one can never stand in for the other.
 */

const SIGN_IN_TTL_MS = 5 * 60 * 1000;
const SIGN_UP_TTL_MS = 15 * 60 * 1000;

function getSecret(): string {
  const secret = authSecret();
  if (!secret) {
    throw new Error("BETTER_AUTH_SECRET (or AUTH_SECRET) is not configured");
  }
  return secret;
}

function sign(fields: string[], ttlMs: number): string {
  const payload = [...fields, String(Date.now() + ttlMs)].join("|");
  const sig = createHmac("sha256", getSecret()).update(payload).digest("hex");
  return Buffer.from(`${payload}|${sig}`).toString("base64url");
}

/** The signed fields and the expiry, or null when forged or expired. */
function verify(proof: string): { fields: string[]; expiresAt: Date } | null {
  try {
    const decoded = Buffer.from(proof, "base64url").toString("utf8");
    const lastPipe = decoded.lastIndexOf("|");
    if (lastPipe === -1) return null;

    const payload = decoded.slice(0, lastPipe);
    const sig = Buffer.from(decoded.slice(lastPipe + 1), "hex");
    const expected = Buffer.from(
      createHmac("sha256", getSecret()).update(payload).digest("hex"),
      "hex"
    );
    if (sig.length !== expected.length || !timingSafeEqual(sig, expected)) return null;

    const fields = payload.split("|");
    const expires = Number(fields.pop());
    if (!Number.isFinite(expires) || Date.now() > expires) return null;
    return { fields, expiresAt: new Date(expires) };
  } catch {
    return null;
  }
}

export function createPhoneBookingProof(userId: string, phone: string): string {
  return sign(["sign-in", userId, phone], SIGN_IN_TTL_MS);
}

export function verifyPhoneBookingProof(proof: string): { userId: string; phone: string } | null {
  const fields = verify(proof)?.fields;
  if (!fields || fields.length !== 3 || fields[0] !== "sign-in") return null;
  const [, userId, phone] = fields;
  return userId && phone ? { userId, phone } : null;
}

export function createPhoneSignUpProof(phone: string): string {
  return sign(["sign-up", phone, randomUUID()], SIGN_UP_TTL_MS);
}

/** A sign-up proof's number, its id (a UUID, spent once) and when it stops working. */
export type PhoneSignUpProof = { phone: string; id: string; expiresAt: Date };

export function verifyPhoneSignUpProof(proof: string): PhoneSignUpProof | null {
  const verified = verify(proof);
  const fields = verified?.fields;
  if (!verified || !fields || fields.length !== 3 || fields[0] !== "sign-up") return null;
  const [, phone, id] = fields;
  return phone && id ? { phone, id, expiresAt: verified.expiresAt } : null;
}
