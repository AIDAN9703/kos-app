/**
 * Better Auth's email-link tokens (a JWT, HS256): /verify-email?token=…
 *
 * A plain "confirm my email" token carries only `email`. The profile's email
 * change adds `updateTo` (the new address) and a `requestType`: the approval
 * link to the old address, then the confirm link to the new one. Both are
 * bound to the signed-in account that asked for the change.
 *
 * Read here without checking the signature. That's only ever used to refuse
 * (a plain token) or to pass a token on to Better Auth, which checks the
 * signature before it changes anything.
 */

/** What a token says, as far as the app needs it. Null fields weren't in it. */
export type EmailLinkClaims = {
  /** The account's address when the link was made, lowercased. */
  email: string | null;
  /** The new address an email-change link is for, lowercased. */
  updateTo: string | null;
  requestType: string | null;
};

const text = (value: unknown, lower = false): string | null =>
  typeof value === "string" && value !== "" ? (lower ? value.toLowerCase() : value) : null;

/** The token's claims, or null when it isn't a token we can read. */
export function readEmailLinkToken(token: unknown): EmailLinkClaims | null {
  if (typeof token !== "string") return null;
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!claims || typeof claims !== "object") return null;
    const c = claims as Record<string, unknown>;
    return {
      email: text(c.email, true),
      updateTo: text(c.updateTo, true),
      requestType: text(c.requestType),
    };
  } catch {
    return null;
  }
}

/**
 * Whether a token belongs to the profile's email change (it names the new
 * address). Every other token, including one we can't read, is treated as a
 * plain "confirm my email" link, which the app no longer honours.
 */
export function isEmailChangeToken(token: unknown): boolean {
  return readEmailLinkToken(token)?.updateTo != null;
}
