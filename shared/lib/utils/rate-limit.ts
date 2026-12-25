import { headers } from "next/headers";

/**
 * Minimal in-memory fixed-window rate limiter.
 *
 * Per-instance only (resets on deploy/restart, not shared across serverless
 * instances): for staff who press a button too often, and promo-code tries,
 * which give some back (code-tries.ts). What a stranger can reach is counted
 * in the database instead, one count for every server: codes sent
 * (shared/lib/auth/code-limit.ts) and codes, sign-ups and forms tried
 * (shared/lib/auth/try-limit.ts).
 */

/** The window promo-code tries count over. */
export const TEN_MINUTES = 10 * 60 * 1000;

type WindowEntry = { count: number; resetAt: number };

const buckets = new Map<string, WindowEntry>();

// Opportunistic cleanup so the map can't grow unbounded.
function sweep(now: number) {
  if (buckets.size < 10_000) return;
  for (const [key, entry] of buckets) {
    if (entry.resetAt <= now) buckets.delete(key);
  }
}

export function checkRateLimit(
  key: string,
  { limit, windowMs }: { limit: number; windowMs: number }
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  sweep(now);

  const entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  entry.count += 1;
  if (entry.count > limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000),
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

/** Gives some of a key's tries back: for a caller that takes its highest cost up front (code-tries.ts). */
export function giveBackTries(key: string, tries: number): void {
  const entry = buckets.get(key);
  if (entry) entry.count = Math.max(0, entry.count - tries);
}

/** Best-effort client IP for rate-limit keys (proxy-aware). */
export async function getClientIp(): Promise<string> {
  const headerList = await headers();
  const forwarded = headerList.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return headerList.get("x-real-ip") || "unknown";
}
