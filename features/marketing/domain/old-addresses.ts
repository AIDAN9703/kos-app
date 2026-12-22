import { withSearchParams } from "@/features/settings/domain/redirects";

/**
 * Where Marketing's old addresses go now (PORTALS 3.4). Campaigns and the
 * Blog are the Marketing pill's sections, under /admin/marketing. Before
 * that they sat behind the gear (Settings > Campaigns and Settings > Blog,
 * until 2026-12-22), and before that at /admin/marketing/<id> (a campaign)
 * and /admin/blog (the blog). Each old
 * page redirects here in one hop, keeping the id and the whole query, so a
 * bookmark or a link in an email still lands. The Mailing list's old
 * addresses are features/people/domain/old-addresses.ts. Pure.
 */

/** The URL's query as a page gets it (searchParams). */
export type OldParams = Record<string, string | string[] | undefined>;

/** Marketing > Campaigns and Marketing > Blog (ADMIN_MARKETING_SECTIONS). */
export const CAMPAIGNS_HREF = "/admin/marketing/campaigns";
export const BLOG_HREF = "/admin/marketing/blog";

/** An old Campaigns list: Marketing > Campaigns. */
export function oldCampaignsTarget(params: OldParams = {}): string {
  return withSearchParams(CAMPAIGNS_HREF, params);
}

/** An old campaign's page: the same campaign under Marketing > Campaigns. */
export function oldCampaignTarget(id: string, params: OldParams = {}): string {
  return withSearchParams(`${CAMPAIGNS_HREF}/${encodeURIComponent(id)}`, params);
}

/** An old Blog list: Marketing > Blog. */
export function oldBlogTarget(params: OldParams = {}): string {
  return withSearchParams(BLOG_HREF, params);
}

/** An old New post page: New post under Marketing > Blog. */
export function oldNewPostTarget(params: OldParams = {}): string {
  return withSearchParams(`${BLOG_HREF}/create`, params);
}

/** An old post's page: the same post's editor under Marketing > Blog. */
export function oldPostTarget(id: string, params: OldParams = {}): string {
  return withSearchParams(`${BLOG_HREF}/${encodeURIComponent(id)}/edit`, params);
}
