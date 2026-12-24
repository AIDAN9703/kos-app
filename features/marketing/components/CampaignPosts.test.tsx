import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SocialPost } from "@/features/marketing/marketing.types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/features/marketing/social-posts.actions", () => ({}));
vi.mock("@/features/marketing/studio.actions", () => ({}));
vi.mock("@/features/marketing/social-shares.actions", () => ({}));

const { CampaignPosts } = await import("./CampaignPosts");

// Noon on Tue, Dec 22, 2026 in Miami.
const NOW = new Date("2026-12-22T17:00:00Z");
const CAMPAIGN = { id: "00000000-0000-4000-8000-000000000001", label: "New Year" };

const post = (o: Partial<SocialPost> = {}): SocialPost => ({
  id: "00000000-0000-4000-8000-000000000002",
  title: "Sunset reel",
  channels: ["INSTAGRAM", "TIKTOK"],
  day: "2026-12-26",
  minutes: 600,
  format: null,
  visual: "",
  caption: "",
  imageUrl: null,
  campaign: CAMPAIGN,
  publishedAt: null,
  buffer: null,
  ...o,
});

const words = (posts: SocialPost[]) =>
  renderToStaticMarkup(<CampaignPosts posts={posts} campaign={CAMPAIGN} day={null} now={NOW} />)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

describe("CampaignPosts", () => {
  it("has each post's title, day and time, channels and status", () => {
    const text = words([
      post(),
      post({ id: "2", title: "Boat tour", day: "2027-01-02", minutes: null }),
    ]);
    expect(text).toContain("Sunset reel Sat, Dec 26, 10:00 AM ET Instagram, TikTok Planned");
    expect(text).toContain("Boat tour Sat, Jan 2, 2027 Instagram, TikTok Planned");
  });

  it("says which one nobody has published yet, and which is", () => {
    expect(words([post({ day: "2026-12-21" })])).toContain("Overdue");
    expect(words([post({ day: "2026-12-21", publishedAt: NOW })])).toContain("Published");
  });

  it("says so when there are none, with New post", () => {
    expect(words([])).toContain("Social posts New post No posts planned.");
  });
});
