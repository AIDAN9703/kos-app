import type { MetadataRoute } from "next";
import { SITE_URL } from "@/shared/lib/utils/base-url";

/**
 * /robots.txt: the signed-in areas and the links that carry a secret aren't for search engines.
 * Pages that say noindex themselves (/unsubscribe, /after-sign-in, /403) aren't here: a crawler has
 * to read the page to see it. Off the live site nothing is: a test site's boats and prices aren't real.
 */
export default function robots(): MetadataRoute.Robots {
  if (process.env.VERCEL_ENV !== "production") return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin/",
        "/profile/",
        "/owner",
        "/brokers",
        "/list-your-boat/",
        "/bookings/",
        "/o/",
        "/api/",
        "/sign-in",
        "/sign-up",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
