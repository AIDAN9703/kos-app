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

/**
 * The sign-in pages, /after-sign-in and the step after it: never a page to
 * come back to, or the (auth) layout and /after-sign-in would send someone
 * round in a loop. /sign-up is an old address that now opens /sign-in.
 */
const SIGN_IN_PAGES = [
  "/sign-in",
  "/sign-up",
  "/forgot-password",
  "/reset-password",
  "/after-sign-in",
  "/complete-account",
];

/**
 * The page someone asked to come back to after signing in (?callbackUrl=, a
 * safeRedirectPath), or null when nothing was asked: none given, the home
 * page "/" (the header's Sign in comes from there), somewhere off the site
 * (also once decoded: "/%2F%2Fevil.com"), or a sign-in page itself, matched
 * by whole path segment ("/sign-in/x" is one, "/sign-in-help" isn't) after
 * decoding ("/%73ign-in" is one too).
 */
export function explicitCallback(url: string | null | undefined): string | null {
  const path = safeRedirectPath(url, "");
  if (!path) return null;
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(path, PLACEHOLDER_ORIGIN).pathname).toLowerCase();
  } catch {
    return null;
  }
  if (pathname === "/" || pathname.startsWith("//") || pathname.includes("\\")) return null;
  const signInPage = SIGN_IN_PAGES.some(
    (page) => pathname === page || pathname.startsWith(`${page}/`)
  );
  return signInPage ? null : path;
}

/** `path`, carrying the page asked for (explicitCallback) as ?callbackUrl= when there is one. */
export function withCallback(path: string, callbackUrl: string | null | undefined): string {
  const explicit = explicitCallback(callbackUrl);
  return explicit ? `${path}?callbackUrl=${encodeURIComponent(explicit)}` : path;
}

/**
 * Where every way in finishes (an email or text code, a password, Google, a
 * sign-up, a new password): /after-sign-in, which sends the person on to the
 * page they asked for, else their own area (features/auth/landing.ts).
 */
export function afterSignInHref(callbackUrl?: string | null): string {
  return withCallback("/after-sign-in", callbackUrl);
}
