import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The sign-in card: a code by email or text finishes at /after-sign-in with
 * the page asked for, and the password form is handed that page to finish
 * with (useAuth). Each way's own screen is a stand-in here.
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
const { EmailCodeSignIn } = await import("./EmailCodeSignIn");
const { PhoneCodeSignIn } = await import("./PhoneCodeSignIn");
const { default: AuthForm } = await import("./AuthForm");

const BOOKING = "/bookings/b1/details?start=2026-12-01T10%3A00&guests=6";

/** The first element of this type on the card. */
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

/** Signs in on the card's current screen; where the browser went. */
function finishOn(screen: unknown, callbackUrl?: string): unknown[][] {
  router.push.mockClear();
  const element = find(SignInPanel({ callbackUrl }), screen);
  expect(element).not.toBeNull();
  (element!.props.onSuccess as () => void)();
  return router.push.mock.calls;
}

beforeEach(() => {
  state.method = null;
});

describe("SignInPanel", () => {
  it("a code by email finishes at /after-sign-in, with the page asked for or none", () => {
    expect(finishOn(EmailCodeSignIn)).toEqual([["/after-sign-in"]]);
    expect(finishOn(EmailCodeSignIn, BOOKING)).toEqual([
      [`/after-sign-in?callbackUrl=${encodeURIComponent(BOOKING)}`],
    ]);
  });

  it("so does a code by text", () => {
    state.method = "phone";
    expect(finishOn(PhoneCodeSignIn)).toEqual([["/after-sign-in"]]);
    expect(finishOn(PhoneCodeSignIn, BOOKING)).toEqual([
      [`/after-sign-in?callbackUrl=${encodeURIComponent(BOOKING)}`],
    ]);
  });

  it("the password form is handed the page asked for, and nothing when there's none", () => {
    state.method = "password";
    expect(find(SignInPanel({ callbackUrl: BOOKING }), AuthForm)?.props).toMatchObject({
      embeddedCallbackUrl: BOOKING,
    });
    expect(find(SignInPanel({}), AuthForm)?.props.embeddedCallbackUrl).toBeUndefined();
  });
});
