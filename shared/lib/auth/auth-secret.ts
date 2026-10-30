/**
 * The one auth secret: BETTER_AUTH_SECRET (the name Better Auth's docs use),
 * else AUTH_SECRET (what the trial's .env.local sets). Better Auth signs
 * sessions with it, and the texted-code proofs and owner answer links sign
 * with it too (each HMAC labelled), so all three read it here and can't
 * drift apart. An empty value counts as unset, as it does in Better Auth.
 */
export function authSecret(): string | undefined {
  return process.env.BETTER_AUTH_SECRET || process.env.AUTH_SECRET || undefined;
}
