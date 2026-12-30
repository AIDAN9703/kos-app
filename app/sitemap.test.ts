import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getPublicBoatIds: vi.fn(), getPublishedBlogPosts: vi.fn() }));
vi.mock("@/features/boats/boat.data", () => ({ getPublicBoatIds: mocks.getPublicBoatIds }));
vi.mock("@/features/blog/blog.data", () => ({
  getPublishedBlogPosts: mocks.getPublishedBlogPosts,
}));

const { default: sitemap, SITEMAP_PAGES } = await import("./sitemap");
const { default: robots } = await import("./robots");

/** The public pages with an address of their own, from the folders under app/(root). */
function publicPages(): string[] {
  const root = fileURLToPath(new URL("./(root)", import.meta.url));
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith("page.tsx") && !file.includes("["))
    .map((file) => {
      const folders = relative(root, join(root, file)).split("/").slice(0, -1);
      return `/${folders.filter((f) => !f.startsWith("(")).join("/")}`;
    });
}

/** Public, and not for search engines: a redirect, "no access", and a guest's own receipt. */
const LEFT_OUT = ["/contact", "/403", "/bookings/payment-success"];

describe("/sitemap.xml", () => {
  it("lists every public page but the ones left out on purpose", () => {
    expect([...SITEMAP_PAGES, ...LEFT_OUT].sort()).toEqual(publicPages().sort());
  });

  it("adds the experiences, the listed boats and the published posts, on the public address", async () => {
    mocks.getPublicBoatIds.mockResolvedValue(["boat-1"]);
    const publishedAt = new Date("2026-12-01T15:00:00Z");
    mocks.getPublishedBlogPosts.mockResolvedValue([
      { slug: "winter-in-miami", publishedAt },
      { slug: "undated", publishedAt: null },
    ]);
    const entries = await sitemap();
    expect(entries).toContainEqual({ url: "https://www.kosyachts.com" });
    expect(entries).toContainEqual({ url: "https://www.kosyachts.com/experiences/sunset-cruises" });
    expect(entries.filter((e) => e.url.includes("/experiences/"))).toHaveLength(6);
    expect(entries).toContainEqual({ url: "https://www.kosyachts.com/boats/boat-1" });
    expect(entries).toContainEqual({
      url: "https://www.kosyachts.com/news/winter-in-miami",
      lastModified: publishedAt,
    });
    expect(entries).toContainEqual({ url: "https://www.kosyachts.com/news/undated" });
  });
});

describe("/robots.txt", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("keeps crawlers out of a test site altogether", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(robots()).toEqual({ rules: { userAgent: "*", disallow: "/" } });
  });

  it("keeps crawlers out of the signed-in areas and the secret links, and names the sitemap", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const { rules, sitemap: address } = robots();
    expect(rules).toMatchObject({
      disallow: expect.arrayContaining(["/admin/", "/profile/", "/bookings/", "/o/", "/api/"]),
    });
    expect(address).toBe("https://www.kosyachts.com/sitemap.xml");
  });
});
