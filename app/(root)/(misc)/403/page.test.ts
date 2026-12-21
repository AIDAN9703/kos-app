import { isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppSession } from "@/shared/lib/utils/auth-utils";

/**
 * The 403 page: signed in, "You don't have access to that
 * page." with one button to the person's own area under its name, and a
 * quiet way to the website; signed out, Sign in. Never indexed.
 */

const state = vi.hoisted(() => ({ session: null as AppSession | null }));

vi.mock("@/shared/lib/utils/auth-utils", () => ({ getSession: async () => state.session }));

const { default: ForbiddenPage, metadata } = await import("./page");

function signedIn(flags: Partial<AppSession["user"]> = {}): AppSession {
  return {
    user: {
      id: "u1",
      email: "someone@example.com",
      name: "Someone",
      firstName: null,
      lastName: null,
      profileImage: null,
      phoneNumber: null,
      phoneVerified: false,
      emailVerified: true,
      roles: ["customer"],
      isStaff: false,
      isAdmin: false,
      isSuperAdmin: false,
      isBroker: false,
      isOwner: false,
      isCaptain: false,
      isCrew: false,
      ...flags,
    },
    session: { id: "s1", expiresAt: new Date(), impersonatedBy: null },
  };
}

/** The words a piece of the page shows. */
function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return "";
}

/** Every link on the page, in order: where it goes and its words. */
function linksOf(node: ReactNode): { href: string; text: string }[] {
  if (Array.isArray(node)) return node.flatMap(linksOf);
  if (!isValidElement(node)) return [];
  const props = node.props as { href?: unknown; children?: ReactNode };
  const own =
    typeof props.href === "string" ? [{ href: props.href, text: textOf(props.children) }] : [];
  return [...own, ...linksOf(props.children)];
}

beforeEach(() => {
  state.session = null;
});

describe("the 403 page", () => {
  it("sends someone signed in to their own area, by its name, with a quiet way to the website", async () => {
    const cases: [Partial<AppSession["user"]>, string, string][] = [
      [{ isStaff: true, isAdmin: true, isSuperAdmin: true, isOwner: true }, "/admin", "Admin"],
      [{ isBroker: true, isCaptain: true }, "/brokers", "Broker portal"],
      [{ isOwner: true }, "/owner", "Owner portal"],
      [{ isCaptain: true }, "/profile/captain", "Captain dashboard"],
      [{ isCrew: true }, "/profile/crew", "Crew trips"],
      [{}, "/profile", "Your profile"],
    ];
    for (const [flags, href, label] of cases) {
      state.session = signedIn(flags);
      const page = await ForbiddenPage();
      expect(textOf(page)).toContain("You don't have access to that page.");
      expect(linksOf(page)).toEqual([
        { href, text: label },
        { href: "/", text: "View the website" },
      ]);
    }
  });

  it("asks someone signed out to sign in", async () => {
    const page = await ForbiddenPage();
    expect(linksOf(page)[0]).toEqual({ href: "/sign-in", text: "Sign in" });
  });

  it("is never indexed", () => {
    expect(metadata).toMatchObject({ title: "No access", robots: { index: false } });
  });
});
