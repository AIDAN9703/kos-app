import type { MetadataRoute } from "next";
import { EXPERIENCES } from "@/features/_marketing/experiences/experiences";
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

/** /sitemap.xml: what search engines should know about: the pages, every experience, every listed boat and every published post. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [boatIds, posts] = [await getPublicBoatIds(), await getPublishedBlogPosts({ limit: 1000 })];
  return [
    ...SITEMAP_PAGES.map((path) => ({ url: `${SITE_URL}${path === "/" ? "" : path}` })),
    ...EXPERIENCES.map(({ slug }) => ({ url: `${SITE_URL}/experiences/${slug}` })),
    ...boatIds.map((id) => ({ url: `${SITE_URL}/boats/${id}` })),
    ...posts.map((post) => ({
      url: `${SITE_URL}/news/${encodeURIComponent(post.slug)}`,
      ...(post.publishedAt ? { lastModified: post.publishedAt } : {}),
    })),
  ];
}
