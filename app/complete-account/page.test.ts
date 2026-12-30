import { isValidElement, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppSession } from "@/shared/lib/utils/auth-utils";

/** /complete-account: the one step between signing in and everything else, for a guest. */

const state = vi.hoisted(() => ({ session: null as AppSession | null }));

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("@/shared/lib/utils/auth-utils", () => ({ getSession: async () => state.session }));
vi.mock("@/features/auth/components/AuthFrame", () => ({ AuthFrame: () => null }));
vi.mock("@/features/auth/components/CompleteAccountPanel", () => ({
  CompleteAccountPanel: () => null,
}));

/** Exactly this redirect: a plain string would pass any that starts the same. */
const redirectTo = (path: string) =>
  new RegExp(`^REDIRECT ${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

const { default: CompleteAccountPage } = await import("./page");
const { CompleteAccountPanel } = await import("@/features/auth/components/CompleteAccountPanel");

function signedIn(flags: Partial<AppSession["user"]> = {}): AppSession {
  return {
    user: {
      id: "u1",
      email: "someone@example.com",
      name: "someone",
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

const TRIP = "/profile/trips/KOS-1";
const visit = (callbackUrl?: string) =>
  CompleteAccountPage({ searchParams: Promise.resolve({ callbackUrl }) });

beforeEach(() => {
  state.session = null;
});

describe("/complete-account", () => {
  it("sends someone signed out to sign in, keeping the page asked for", async () => {
    await expect(visit()).rejects.toThrow(/^REDIRECT \/sign-in$/);
    await expect(visit(TRIP)).rejects.toThrow(
      redirectTo(`/sign-in?callbackUrl=${encodeURIComponent(TRIP)}`)
    );
  });

  it("shows the form to a guest whose account lacks a name or a phone number", async () => {
    state.session = signedIn({ firstName: "Maria" });
    const page = (await visit(TRIP)) as ReactElement<{ children: ReactElement }>;
    const panel = page.props.children;
    expect(isValidElement(panel) && panel.type).toBe(CompleteAccountPanel);
    expect(panel.props).toEqual({
      account: { firstName: "Maria", lastName: null, phoneNumber: null },
      callbackUrl: TRIP,
    });
  });

  it("sends on anyone with nothing to give", async () => {
    state.session = signedIn({
      firstName: "Maria",
      lastName: "Lopez",
      phoneNumber: "+13055550100",
    });
    await expect(visit(TRIP)).rejects.toThrow(redirectTo(TRIP));
    await expect(visit()).rejects.toThrow(/^REDIRECT \/profile$/);
    // People who work with KOS are set up by the team.
    state.session = signedIn({ isStaff: true, isAdmin: true });
    await expect(visit()).rejects.toThrow(/^REDIRECT \/admin$/);
  });
});
