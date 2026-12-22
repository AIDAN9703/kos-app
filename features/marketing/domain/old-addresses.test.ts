import { describe, expect, it } from "vitest";
import { ADMIN_MARKETING_SECTIONS } from "@/shared/lib/constants/navigation-data";
import {
  BLOG_HREF,
  CAMPAIGNS_HREF,
  oldBlogTarget,
  oldCampaignTarget,
  oldCampaignsTarget,
  oldNewPostTarget,
  oldPostTarget,
} from "./old-addresses";

/**
 * Where the old Campaigns and Blog addresses go (behind the gear, then
 * /admin/marketing/<id> and /admin/blog before that): the same page under
 * the Marketing pill, with its id and its whole query. Which redirect page
 * calls which is checked in shared/lib/admin-addresses.test.ts.
 */

describe("the Marketing sections the old addresses go to", () => {
  it("are the Marketing pill's own Campaigns and Blog", () => {
    const href = (label: string) => ADMIN_MARKETING_SECTIONS.find((s) => s.label === label)?.href;
    expect(CAMPAIGNS_HREF).toBe(href("Campaigns"));
    expect(BLOG_HREF).toBe(href("Blog"));
  });
});

describe("Campaigns", () => {
  it("sends the old list to Marketing > Campaigns, with the query", () => {
    expect(oldCampaignsTarget()).toBe("/admin/marketing/campaigns");
    expect(oldCampaignsTarget({})).toBe("/admin/marketing/campaigns");
    expect(oldCampaignsTarget({ new: "1", status: ["draft", "sent"] })).toBe(
      "/admin/marketing/campaigns?new=1&status=draft&status=sent"
    );
  });

  it("sends an old campaign to the same campaign, its id encoded, with the query", () => {
    expect(oldCampaignTarget("c-1")).toBe("/admin/marketing/campaigns/c-1");
    expect(oldCampaignTarget("a/b?c", { tab: "sent", q: "x&y" })).toBe(
      "/admin/marketing/campaigns/a%2Fb%3Fc?tab=sent&q=x%26y"
    );
  });
});

describe("the Blog", () => {
  it("sends the old list to Marketing > Blog, with the query", () => {
    expect(oldBlogTarget()).toBe("/admin/marketing/blog");
    expect(oldBlogTarget({ search: "boat show", page: "2" })).toBe(
      "/admin/marketing/blog?search=boat+show&page=2"
    );
  });

  it("sends old New post to New post, not to the list", () => {
    expect(oldNewPostTarget()).toBe("/admin/marketing/blog/create");
    expect(oldNewPostTarget({ from: "x" })).toBe("/admin/marketing/blog/create?from=x");
  });

  it("sends an old post to the same post's editor, its id encoded, with the query", () => {
    expect(oldPostTarget("p-7")).toBe("/admin/marketing/blog/p-7/edit");
    expect(oldPostTarget("a b", { preview: "1" })).toBe(
      "/admin/marketing/blog/a%20b/edit?preview=1"
    );
  });

  it("drops a key with no value, as the pages' searchParams do", () => {
    expect(oldBlogTarget({ search: undefined })).toBe("/admin/marketing/blog");
  });
});
