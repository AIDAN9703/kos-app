import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

/**
 * Pages only a visitor's own state explains: /after-sign-in (it only
 * redirects), /403, and someone's own unsubscribe link. Search engines are
 * told not to index them, and the sitemap leaves them out.
 */

vi.mock("@/shared/lib/utils/auth-utils", () => ({ getSession: async () => null }));
vi.mock("@/features/marketing/unsubscribe.data", () => ({}));
vi.mock("@/features/marketing/unsubscribe.actions", () => ({}));

const { metadata: afterSignIn } = await import("./after-sign-in/page");
const { metadata: forbidden } = await import("./(root)/(misc)/403/page");
const { metadata: unsubscribe } = await import("./(root)/unsubscribe/[token]/page");
const sitemap = createRequire(import.meta.url)("../next-sitemap.config.js") as {
  exclude: string[];
};

describe("/after-sign-in, /403 and /unsubscribe", () => {
  it("are noindex", () => {
    for (const metadata of [afterSignIn, forbidden, unsubscribe]) {
      expect(metadata.robots).toEqual({ index: false, follow: false });
    }
  });

  it("are left out of the sitemap", () => {
    expect(sitemap.exclude).toEqual(
      expect.arrayContaining(["/after-sign-in", "/403", "/unsubscribe/*"])
    );
  });
});
