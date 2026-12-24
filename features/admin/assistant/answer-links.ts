const SITE_HOSTS: readonly string[] = ["kosyachts.com", "www.kosyachts.com"];

/** Read against the site, so "//host" shows itself as somewhere else. */
const BASE = "https://www.kosyachts.com";

/**
 * Where a link in an answer may lead: an admin page, or a page of the public website. Null for
 * everything else, which is drawn as plain text. Words a guest wrote can end up in an answer, so
 * a link must never carry the reader, or what they read, anywhere else.
 */
export function safeAnswerLink(href: string | undefined): string | null {
  // A browser reads "\" as "/", and drops tabs and line breaks out of an address.
  if (!href || /[\\\s]|%5c/i.test(href) || !URL.canParse(href, BASE)) return null;
  const url = new URL(href, BASE);
  if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
  if (!SITE_HOSTS.includes(url.hostname)) return null;
  // No page of ours has either in its path, and both can hide where it leads ("//api", "/%61pi").
  if (/%|\/\//.test(url.pathname)) return null;
  // The parsed path, with every "../" already followed.
  const isPage = (root: string) => url.pathname === root || url.pathname.startsWith(`${root}/`);
  if (href.startsWith("/")) {
    return !href.startsWith("//") && isPage("/admin")
      ? `${url.pathname}${url.search}${url.hash}`
      : null;
  }
  return /^https:/i.test(href) && !isPage("/api") ? url.href : null;
}
