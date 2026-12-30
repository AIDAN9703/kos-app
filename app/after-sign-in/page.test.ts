import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppSession } from "@/shared/lib/utils/auth-utils";

/** /after-sign-in: where every way in finishes. It reads the session and redirects. */

const state = vi.hoisted(() => ({ session: null as AppSession | null }));

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("@/shared/lib/utils/auth-utils", () => ({ getSession: async () => state.session }));

/** Exactly this redirect: a plain string would pass any that starts the same. */
const redirectTo = (path: string) =>
  new RegExp(`^REDIRECT ${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

const { default: AfterSignInPage } = await import("./page");

function signedIn(flags: Partial<AppSession["user"]> = {}): AppSession {
  return {
    user: {
      id: "u1",
      email: "someone@example.com",
      name: "Some One",
      firstName: "Some",
      lastName: "One",
      profileImage: null,
      phoneNumber: "+13055550100",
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

function visit(query: { callbackUrl?: string | string[] } = {}) {
  return AfterSignInPage({ searchParams: Promise.resolve(query) });
}

beforeEach(() => {
  state.session = null;
});

describe("/after-sign-in", () => {
  it("sends a signed-in person to their own area when nothing was asked", async () => {
    state.session = signedIn({ isBroker: true, isOwner: true });
    await expect(visit()).rejects.toThrow(/^REDIRECT \/brokers$/);
    state.session = signedIn();
    await expect(visit({ callbackUrl: "/" })).rejects.toThrow(/^REDIRECT \/profile$/);
  });

  it("sends them on to the page they asked for", async () => {
    state.session = signedIn({ isStaff: true, isAdmin: true });
    const booking = "/bookings/b1/details?start=2026-12-01T10%3A00&guests=6";
    await expect(visit({ callbackUrl: booking })).rejects.toThrow(redirectTo(booking));
    // A repeated ?callbackUrl=: the first one counts.
    await expect(visit({ callbackUrl: ["/profile/trips/KOS-1", "/admin"] })).rejects.toThrow(
      redirectTo("/profile/trips/KOS-1")
    );
  });

  it("sends a guest whose account lacks a name or a phone number to give them first", async () => {
    state.session = signedIn({ phoneNumber: null });
    await expect(visit()).rejects.toThrow(/^REDIRECT \/complete-account$/);
    const trip = "/profile/trips/KOS-1";
    await expect(visit({ callbackUrl: trip })).rejects.toThrow(
      redirectTo(`/complete-account?callbackUrl=${encodeURIComponent(trip)}`)
    );
    // People who work with KOS are set up by the team.
    state.session = signedIn({ phoneNumber: null, isCaptain: true });
    await expect(visit({ callbackUrl: trip })).rejects.toThrow(redirectTo(trip));
  });

  it("never loops on itself or a sign-in page, and never leaves the site", async () => {
    state.session = signedIn({ isCaptain: true });
    for (const callbackUrl of ["/after-sign-in?callbackUrl=%2Fadmin", "/sign-in", "//evil.com"]) {
      await expect(visit({ callbackUrl })).rejects.toThrow(/^REDIRECT \/profile\/captain$/);
    }
  });

  it("sends someone with no session back to sign in, keeping the page asked for", async () => {
    await expect(visit({ callbackUrl: "/owner-invite/tok" })).rejects.toThrow(
      redirectTo(`/sign-in?callbackUrl=${encodeURIComponent("/owner-invite/tok")}`)
    );
    await expect(visit()).rejects.toThrow(/^REDIRECT \/sign-in$/);
    await expect(visit({ callbackUrl: "https://evil.com" })).rejects.toThrow(
      /^REDIRECT \/sign-in$/
    );
  });
});
