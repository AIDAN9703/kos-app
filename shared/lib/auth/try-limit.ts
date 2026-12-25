import "server-only";

import { createHash } from "node:crypto";

import { checkRateLimit } from "@/shared/lib/utils/rate-limit";
import { auth } from "./auth";
import { takeSend, type SendLimit } from "./code-limit";

/**
 * How often one caller, address or link may try something a stranger can
 * reach: guessing a texted code, finishing a sign-up, an owner invite, the
 * website's forms. One count for every server, in the same table and by the
 * same rules as the sign-in codes sent (code-limit.ts), so a window is an hour
 * at most.
 *
 * `what` names the thing being tried; `value` is who or what is trying, kept
 * only as a hash. When the count can't be read (the database is briefly
 * unreachable) this server's own count stands in, so a form never closes and
 * a code never opens to guessing because of it.
 */
export async function takeTry(what: string, value: string, limit: SendLimit): Promise<boolean> {
  const key = tryKey(what, value);
  try {
    const { adapter } = await auth.$context;
    return (await takeSend(adapter, key, limit)).allowed;
  } catch (error) {
    console.error(`[try-limit] Counting ${what} on this server only:`, error);
    return checkRateLimit(key, { limit: limit.max, windowMs: limit.window * 1000 }).allowed;
  }
}

/** A count's key. "try:" keeps it apart from Better Auth's own keys and the codes sent. */
export function tryKey(what: string, value: string): string {
  const hash = createHash("sha256").update(value.trim().toLowerCase()).digest("base64url");
  return `try:${what}:${hash}`;
}
