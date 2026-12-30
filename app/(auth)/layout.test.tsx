import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppSession } from "@/shared/lib/utils/auth-utils";

/**
 * The (auth) layout: a signed-in visitor on sign in or forgot
 * password goes where /after-sign-in would send them, from this request's
 * own ?callbackUrl=. It must be the same answer: a text code is a server
 * action that sets the session cookie, so Next renders this layout again in
 * the action's answer, alongside the panel's own move (ARCHITECTURE, Signing in).
 */

type Store = { type: string; url: { pathname: string; search: string } };

const state = vi.hoisted(() => ({
  session: null as AppSession | null,
  store: null as Store | null,
}));

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T,>(fn: T) => fn,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ getAll: () => [] }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("next/dist/server/app-render/work-unit-async-storage.external", () => ({
  workUnitAsyncStorage: { getStore: () => state.store },
}));
vi.mock("@/shared/lib/auth/auth", () => ({
  auth: { api: { getSession: async () => state.session } },
}));
vi.mock("@/features/auth/components/AuthFrame", () => ({
  AuthFrame: ({ children }: { children: unknown }) => children,
}));

/** Exactly this redirect: a plain string would pass any that starts the same. */
const redirectTo = (path: string) =>
  new RegExp(`^REDIRECT ${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

const { default: Layout } = await import("./layout");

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

/** This request renders `pathname` with `search` (as the router sends it). */
function rendering(pathname: string, search = ""): Store {
  return { type: "request", url: { pathname, search } };
}

const render = () => Layout({ children: "the form" });

beforeEach(() => {
  state.session = null;
  state.store = rendering("/sign-in");
});

describe("the (auth) layout", () => {
  it("lets a booking's callback win, as the text-code action's re-render sees it", async () => {
    const booking = "/bookings/b1/details?start=2026-12-01T10:00&end=2026-12-01T14:00&guests=6";
    state.session = signedIn({ isStaff: true, isAdmin: true });
    state.store = rendering("/sign-in", `?callbackUrl=${encodeURIComponent(booking)}&_rsc=abc`);
    await expect(render()).rejects.toThrow(redirectTo(booking));
  });

  it("sends someone with no callback to their own area, not the profile", async () => {
    state.session = signedIn({ isStaff: true, isAdmin: true });
    await expect(render()).rejects.toThrow(/^REDIRECT \/admin$/);
    state.session = signedIn({ isBroker: true });
    state.store = rendering("/sign-up");
    await expect(render()).rejects.toThrow(/^REDIRECT \/brokers$/);
    state.session = signedIn({ isOwner: true });
    state.store = rendering("/forgot-password");
    await expect(render()).rejects.toThrow(/^REDIRECT \/owner$/);
    state.session = signedIn();
    await expect(render()).rejects.toThrow(/^REDIRECT \/profile$/);
  });

  it("falls back to the area for a sign-in page, the home page or another site", async () => {
    state.session = signedIn({ isCaptain: true });
    for (const callbackUrl of [
      "/sign-in",
      "/after-sign-in?callbackUrl=%2Fadmin",
      "/",
      "//evil.com",
    ]) {
      state.store = rendering("/sign-in", `?callbackUrl=${encodeURIComponent(callbackUrl)}`);
      await expect(render(), callbackUrl).rejects.toThrow(/^REDIRECT \/profile\/captain$/);
    }
  });

  it("falls back to the area when the request store isn't there", async () => {
    state.session = signedIn({ isBroker: true });
    state.store = null;
    await expect(render()).rejects.toThrow(/^REDIRECT \/brokers$/);
  });

  it("shows the page to someone signed out", async () => {
    state.store = rendering("/sign-in", "?callbackUrl=%2Fadmin");
    await expect(render()).resolves.toBeTruthy();
  });
});
