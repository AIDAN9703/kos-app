import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Where the browser's password and Google sign-ins finish:
 * Google comes back through /after-sign-in carrying the page asked for, and
 * a failed Google sign-in comes back to /sign-in keeping it. A password
 * sign-in gets no callbackURL (Better Auth would answer redirect: true and
 * move the browser itself); the form moves on to /after-sign-in.
 */

const client = vi.hoisted(() => ({
  social: vi.fn(async (_: unknown) => ({ data: null, error: null })),
  email: vi.fn(async (_: unknown) => ({ data: {}, error: null })),
}));

vi.mock("@/shared/lib/auth/auth-client", () => ({
  authClient: { signIn: { social: client.social, email: client.email } },
}));

const { continueWithGoogle, signInWithEmail } = await import("./email-auth");

beforeEach(() => {
  client.social.mockClear();
  client.email.mockClear();
});

describe("continueWithGoogle", () => {
  it("comes back through /after-sign-in with the page asked for, and to /sign-in with it on failure", async () => {
    const booking = "/bookings/b1/details?start=2026-12-05T14:00&guests=6";
    await continueWithGoogle(booking);
    expect(client.social).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: `/after-sign-in?callbackUrl=${encodeURIComponent(booking)}`,
      errorCallbackURL: `/sign-in?callbackUrl=${encodeURIComponent(booking)}`,
    });
  });

  it("with nothing asked (or the home page, or a sign-in page), lands in the area", async () => {
    for (const nothing of [
      undefined,
      null,
      "/",
      "/sign-in?callbackUrl=%2Fadmin",
      "https://evil.com",
    ]) {
      await continueWithGoogle(nothing);
      expect(client.social).toHaveBeenLastCalledWith({
        provider: "google",
        callbackURL: "/after-sign-in",
        errorCallbackURL: "/sign-in",
      });
    }
  });

  it("keeps the slashes of the page asked for in the query, never in the path (Better Auth refuses %2F there)", async () => {
    await continueWithGoogle("/profile/trips/KOS-1042");
    const { callbackURL } = client.social.mock.calls[0][0] as { callbackURL: string };
    expect(new URL(callbackURL, "https://kos.invalid").pathname).toBe("/after-sign-in");
  });
});

describe("signInWithEmail", () => {
  it("sends no callbackURL", async () => {
    await signInWithEmail({ email: " Someone@Example.com ", password: "a-long-password-1" });
    expect(client.email).toHaveBeenCalledWith({
      email: "someone@example.com",
      password: "a-long-password-1",
    });
  });
});
