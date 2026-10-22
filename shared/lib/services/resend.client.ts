import "server-only";

import { Resend } from "resend";

let client: Resend | null = null;

/**
 * The one Resend client for transactional mail (email-transport.ts). It
 * throws when RESEND_API_KEY isn't set, so a send without a key fails, and
 * its message row says why, instead of passing silently.
 */
export function getResend(): Resend {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("RESEND_API_KEY is not configured");
  client ??= new Resend(apiKey);
  return client;
}
