import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

/**
 * Pages only a visitor's own state explains: /after-sign-in (it only
 * redirects) and /403. Search engines are told not to index them, and the
 * sitemap leaves them out.
 */

vi.mock("@/shared/lib/utils/auth-utils", () => ({ getSession: async () => null }));

const { metadata: afterSignIn } = await import("./after-sign-in/page");
const { metadata: forbidden } = await import("./(root)/(misc)/403/page");
const sitemap = createRequire(import.meta.url)("../next-sitemap.config.js") as {
  exclude: string[];
};

describe("/after-sign-in and /403", () => {
  it("are noindex", () => {
    for (const metadata of [afterSignIn, forbidden]) {
      expect(metadata.robots).toEqual({ index: false, follow: false });
    }
  });

  it("are left out of the sitemap", () => {
    expect(sitemap.exclude).toEqual(expect.arrayContaining(["/after-sign-in", "/403"]));
  });
});
