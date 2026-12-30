import { describe, expect, it, vi } from "vitest";

/**
 * Pages only a visitor's own state explains: /after-sign-in (it only
 * redirects), /complete-account (the step after it), /403, and someone's own
 * unsubscribe link. Search engines are
 * told not to index them, and the sitemap leaves them out (sitemap.test.ts).
 */

vi.mock("@/shared/lib/utils/auth-utils", () => ({ getSession: async () => null }));
vi.mock("@/features/marketing/unsubscribe.data", () => ({}));
vi.mock("@/features/marketing/unsubscribe.actions", () => ({}));
vi.mock("@/features/auth/components/CompleteAccountPanel", () => ({}));

const { metadata: afterSignIn } = await import("./after-sign-in/page");
const { metadata: completeAccount } = await import("./complete-account/page");
const { metadata: forbidden } = await import("./(root)/(misc)/403/page");
const { metadata: unsubscribe } = await import("./(root)/unsubscribe/[token]/page");

describe("/after-sign-in, /complete-account, /403 and /unsubscribe", () => {
  it("are noindex", () => {
    for (const metadata of [afterSignIn, completeAccount, forbidden, unsubscribe]) {
      expect(metadata.robots).toEqual({ index: false, follow: false });
    }
  });
});
