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
