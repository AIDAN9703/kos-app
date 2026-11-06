import { describe, expect, it, vi } from "vitest";

/**
 * The sign-in page passes on only the page someone asked for: with none,
 * no default, so signing in ends in their own area.
 */

vi.mock("@/features/auth/components/SignInPanel", () => ({ SignInPanel: () => null }));

const { default: SignInPage } = await import("./page");

type Query = Record<string, string | string[] | undefined>;

async function panelFor(query: Query) {
  const element = (await SignInPage({ searchParams: Promise.resolve(query) })) as {
    props: { callbackUrl?: string; defaultEmail: string; googleError?: string };
  };
  return element.props;
}

describe("/sign-in", () => {
  it("passes no callback when none was asked for", async () => {
    expect((await panelFor({})).callbackUrl).toBeUndefined();
  });

  it("passes the page asked for, the first when repeated, and Google's error code", async () => {
    expect(
      await panelFor({
        callbackUrl: ["/profile/trips/KOS-1", "/admin"],
        email: "a@b.co",
        error: "BANNED_USER",
      })
    ).toEqual({
      callbackUrl: "/profile/trips/KOS-1",
      defaultEmail: "a@b.co",
      googleError: "BANNED_USER",
    });
  });
});
