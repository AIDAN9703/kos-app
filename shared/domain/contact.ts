import { isPlaceholderEmail } from "@/shared/lib/utils/people-display";

/**
 * A marketplace relay address (Boatsetter, GetMyBoat, reply/relay/inquiry
 * hosts). It reaches the guest only through the platform, so it is never
 * matched on. Tested against the lowercased address; the same regex as
 * relay(e) in SCHEMA §8.3.
 */
export const RELAY_ADDRESS_PATTERN =
  /@((reply|relay|inquiry)[a-z0-9.-]*|([a-z0-9-]+\.)*(boatsetter|getmyboat))\.[a-z]{2,}$/;

/** Trimmed and lowercased; null when empty. A relay address stays an address: check isRelayAddress. */
export function normalizeEmail(raw: string | null | undefined): string | null {
  const email = (raw ?? "").trim().toLowerCase();
  return email === "" ? null : email;
}

export function isRelayAddress(email: string): boolean {
  return RELAY_ADDRESS_PATTERN.test(email.trim().toLowerCase());
}

/**
 * A login address a linked customer's email follows (SCHEMA-REVIEW 4.5): not
 * a marketplace relay or a stand-in (@kos.placeholder), which are never a
 * customer's email. With one of those, the customer's email stays its own.
 */
export function isFollowableAddress(email: string): boolean {
  return !isRelayAddress(email) && !isPlaceholderEmail(email);
}

/**
 * The email a linked customer follows: their login's, normalized, once it's
 * confirmed and followable. Null while it isn't confirmed (an admin's edit
 * stays unconfirmed until the person types a code).
 */
export function loginEmailToFollow(
  login: { email: string | null; emailVerified: boolean } | null | undefined
): string | null {
  const email = normalizeEmail(login?.email);
  return login?.emailVerified && email && isFollowableAddress(email) ? email : null;
}

/**
 * E.164 when the number says enough: a leading "+" keeps its country code,
 * 10 digits are a US number (+1…), and 11 digits starting with 1 are a US
 * number written with its country code. Anything else of 7 digits or more is
 * kept as typed (trimmed). Under 7 digits isn't a phone number: null.
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = phoneDigits(raw);
  if (digits === null) return null;
  const typed = raw.trim();
  if (typed.startsWith("+")) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return typed;
}

/** Every digit, for matching a customer by phone; null under 7 digits. The same as digits(p) in SCHEMA §8.3. */
export function phoneDigits(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/\D/g, "");
  return digits.length >= 7 ? digits : null;
}

/** The first word of the name, for "Hi Maria,". A blank name greets "there". */
export function greetingName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || "there";
}

/**
 * A name that only stands in for one: blank, "Guest", or the start of the
 * person's email ("jsmith88"), which is what an account made by an emailed
 * code is called until its owner says who they are.
 */
export function isStandInName(name: string, email: string | null | undefined): boolean {
  const clean = name.replace(/\s+/g, " ").trim().toLowerCase();
  const local = email?.split("@")[0]?.toLowerCase() ?? "";
  return !clean || clean === "guest" || clean === local;
}
