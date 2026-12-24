import type { NextRequest } from "next/server";

/**
 * The URL Twilio posted to, which its signature covers. Behind Vercel (or a
 * tunnel in development) the forwarded host and scheme are the public ones.
 */
export function publicUrl(request: NextRequest): string {
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (proto) url.protocol = `${proto}:`;
  if (host) {
    // The host setter keeps the old port when the new host has none.
    url.port = "";
    url.host = host;
  }
  return url.toString();
}
