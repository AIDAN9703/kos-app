import { TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { dayWords } from "@/shared/domain/when-words";
import type { BlogListItem } from "@/features/blog/blog.types";

/**
 * How the admin names and dates posts. Pure and client-safe; dates read in
 * the team's zone, the same on the server and in the browser.
 */

export const BLOG_PATH = "/admin/marketing/blog";

/**
 * A post's title without the site name some carry for search engines
 * ("Five sandbars | KOS Yachts" → "Five sandbars"): the admin knows
 * whose blog it is.
 */
export function postHeadline(title: string): string {
  return title.replace(/\s*[|·–—-]\s*KOS Yachts\s*$/i, "").trim() || title;
}

/** "Wed, Oct 28", with the year when it isn't this one. */
export function postDay(at: Date | string, now = new Date()): string {
  return dayWords(typeof at === "string" ? new Date(at) : at, TEAM_TIMEZONE, now);
}

/** The list's date: the day a published post went up, and the day any other was made. */
export function postDate(
  post: Pick<BlogListItem, "status" | "publishedAt" | "createdAt">,
  now = new Date()
): string {
  const at = post.status === "PUBLISHED" && post.publishedAt ? post.publishedAt : post.createdAt;
  return at ? postDay(at, now) : "—";
}

/** What a post can't be saved without, as its form's labels say it. */
const REQUIRED = {
  title: "title",
  slug: "URL slug",
  excerpt: "excerpt",
  content: "content",
  author: "author",
} as const;

/** The form's bottom bar: "Missing: title, content", "Unsaved changes", "No changes". */
export function saveStateWords(
  post: Record<keyof typeof REQUIRED, string>,
  { isNew, changed }: { isNew: boolean; changed: boolean }
): string {
  const missing = (Object.keys(REQUIRED) as (keyof typeof REQUIRED)[]).filter(
    (field) => post[field] === ""
  );
  if (missing.length > 0) return `Missing: ${missing.map((field) => REQUIRED[field]).join(", ")}`;
  if (isNew) return "All sections complete";
  return changed ? "Unsaved changes" : "No changes";
}
