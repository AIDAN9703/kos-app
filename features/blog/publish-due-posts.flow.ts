import "server-only";

import { blogService } from "./blog.service";

/**
 * The tick's `publish-news` step: scheduled news posts whose time has come go up. The news pages
 * read the database on every visit, and the sitemap takes the post within the hour.
 */
export async function publishDuePostsFlow(
  now: Date
): Promise<{ ok: boolean; counts: { published: number } }> {
  return { ok: true, counts: { published: await blogService.publishDue(now) } };
}
