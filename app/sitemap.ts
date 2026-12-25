import type { MetadataRoute } from "next";
import { getPublishedBlogPosts } from "@/features/blog/blog.data";
import { getPublicBoatIds } from "@/features/boats/boat.data";
import { SITE_URL } from "@/shared/lib/utils/base-url";

/** Worked out again at most once an hour, so a new boat or post is listed the same day. */
export const revalidate = 3600;

/** The site's own pages. A new public page goes here (sitemap.test.ts says so when one is missing). */
export const SITEMAP_PAGES = [
  "/",
  "/boats/search",
  "/experiences",
  "/experiences/fishing",
  "/experiences/watersports",
  "/experiences/sand-bar",
  "/experiences/special-events",
  "/experiences/term-charters",
  "/services",
  "/services/charter-management",
  "/services/yacht-management",
  "/services/dock-management",
  "/services/sales",
  "/services/term-charters",
  "/list-your-boat",
  "/kos-yacht-club",
  "/about-us",
  "/careers",
  "/faq",
  "/news",
  "/privacy",
  "/terms-of-service",
  "/cancellation-policy",
  "/cookies",
] as const;

/** /sitemap.xml: what search engines should know about: the pages, every listed boat and every published post. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [boatIds, posts] = [await getPublicBoatIds(), await getPublishedBlogPosts({ limit: 1000 })];
  return [
    ...SITEMAP_PAGES.map((path) => ({ url: `${SITE_URL}${path === "/" ? "" : path}` })),
    ...boatIds.map((id) => ({ url: `${SITE_URL}/boats/${id}` })),
    ...posts.map((post) => ({
      url: `${SITE_URL}/news/${encodeURIComponent(post.slug)}`,
      ...(post.publishedAt ? { lastModified: post.publishedAt } : {}),
    })),
  ];
}
