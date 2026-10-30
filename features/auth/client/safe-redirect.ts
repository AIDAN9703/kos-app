/** A placeholder origin no real address has, to resolve paths against (".invalid" is reserved). */
const PLACEHOLDER_ORIGIN = "https://kos.invalid";

/**
 * Only same-site paths: blocks open redirects via ?callbackUrl=https://evil.com.
 * The path is resolved the way the browser would, so tricks that a string check
 * misses ("/\t/evil.com", "/\\evil.com": browsers drop tabs and newlines and
 * read "\" as "/") still land off-site here and are refused. So is a cleaned
 * path that starts with "//" ("/..//evil.com" resolves to "//evil.com"), which
 * the browser would read as another site once it's handed back.
 */
export function safeRedirectPath(url: string | null | undefined, fallback = "/"): string {
  if (!url || !url.startsWith("/")) return fallback;
  try {
    const resolved = new URL(url, PLACEHOLDER_ORIGIN);
    if (resolved.origin !== PLACEHOLDER_ORIGIN) return fallback;
    const path = `${resolved.pathname}${resolved.search}${resolved.hash}`;
    return path.startsWith("//") ? fallback : path;
  } catch {
    return fallback;
  }
}
