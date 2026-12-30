import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The one set of ways in (SignInWays) and the sign-in page's card around it
 * (SignInPanel): every way hands on to whoever shows it, and the card
 * finishes at /after-sign-in with the page asked for. Each way's own screen
 * is a stand-in here.
 */

const state = vi.hoisted(() => ({ method: null as string | null }));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: <T>(initial: T) => [state.method ?? initial, () => undefined],
  useSyncExternalStore: () => null,
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/shared/lib/auth/auth-client", () => ({ authClient: {} }));
vi.mock("../client/email-auth", () => ({
  continueWithGoogle: () => undefined,
  signInWithEmail: async () => ({ success: true }),
}));
vi.mock("./EmailCodeSignIn", () => ({ EmailCodeSignIn: () => null }));
vi.mock("./PhoneCodeSignIn", () => ({ PhoneCodeSignIn: () => null }));
vi.mock("./AuthForm", () => ({ default: () => null }));

const { SignInPanel } = await import("./SignInPanel");
const { SignInWays } = await import("./SignInWays");
const { EmailCodeSignIn } = await import("./EmailCodeSignIn");
const { PhoneCodeSignIn } = await import("./PhoneCodeSignIn");
const { default: AuthForm } = await import("./AuthForm");

const BOOKING = "/bookings/b1/details?start=2026-12-01T10%3A00&guests=6";

/** The first element of this type in what was drawn. */
function find(node: ReactNode, type: unknown): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = find(child, type);
      if (hit) return hit;
    }
    return null;
  }
  if (!isValidElement<Record<string, unknown>>(node)) return null;
  if (node.type === type) return node;
  return find(node.props.children as ReactNode, type);
}

beforeEach(() => {
  state.method = null;
});

describe("SignInWays", () => {
  it("opens on the email code, with an email from the link filled in", () => {
    const ways = SignInWays({ onSignedIn: () => undefined, defaultEmail: "guest@example.com" });
    expect(find(ways, EmailCodeSignIn)?.props.defaultEmail).toBe("guest@example.com");
    expect(find(ways, PhoneCodeSignIn)).toBeNull();
    expect(find(ways, AuthForm)).toBeNull();
  });

  it("every way in hands on to whoever shows it", () => {
    const onSignedIn = vi.fn();
    expect(find(SignInWays({ onSignedIn }), EmailCodeSignIn)?.props.onSuccess).toBe(onSignedIn);
    state.method = "phone";
    expect(find(SignInWays({ onSignedIn }), PhoneCodeSignIn)?.props.onSuccess).toBe(onSignedIn);
    state.method = "password";
    expect(find(SignInWays({ onSignedIn }), AuthForm)?.props.onSignedIn).toBe(onSignedIn);
  });
});

describe("SignInPanel", () => {
  /** Signs in on the card; where the browser went. */
  function finish(callbackUrl?: string): unknown[][] {
    router.push.mockClear();
    const ways = find(SignInPanel({ callbackUrl }), SignInWays);
    expect(ways?.props.callbackUrl).toBe(callbackUrl);
    (ways!.props.onSignedIn as () => void)();
    return router.push.mock.calls;
  }

  it("finishes at /after-sign-in, with the page asked for or none", () => {
    expect(finish()).toEqual([["/after-sign-in"]]);
    expect(finish(BOOKING)).toEqual([
      [`/after-sign-in?callbackUrl=${encodeURIComponent(BOOKING)}`],
    ]);
  });
});
