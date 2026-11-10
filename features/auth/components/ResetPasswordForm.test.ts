import { describe, expect, it, vi } from "vitest";

import { DEACTIVATED_MESSAGE } from "../deactivated";

/**
 * Finishing a set-up or reset link: Better Auth's reset, then a password
 * sign-in with it, then /after-sign-in (their own area); a dead link shows
 * the expired card, and a deactivated login the one message.
 */

vi.mock("@/shared/lib/auth/auth-client", () => ({ authClient: {} }));

const { finishLink } = await import("./ResetPasswordForm");

const LINK = { token: "abc123", email: "dana@example.com", setup: true };

type Answer = { error: { code?: string; message?: string } | null };

/** Better Auth's two calls, answering as given, in the order they were made. */
function client(reset: Answer, signIn: Answer = { error: null }) {
  const calls: string[] = [];
  return {
    calls,
    resetPassword: async (input: { newPassword: string; token: string }) => {
      calls.push(`reset ${input.token} ${input.newPassword}`);
      return reset;
    },
    signIn: {
      email: async (input: { email: string; password: string }) => {
        calls.push(`sign in ${input.email} ${input.password}`);
        return signIn;
      },
    },
  };
}

describe("finishLink", () => {
  it("saves the password, signs in with it, then goes on through /after-sign-in", async () => {
    const better = client({ error: null });
    expect(await finishLink(better, LINK, "Harbour-1!")).toEqual({
      kind: "signed-in",
      href: "/after-sign-in",
    });
    expect(better.calls).toEqual([
      "reset abc123 Harbour-1!",
      "sign in dana@example.com Harbour-1!",
    ]);
  });

  it("goes on to the page the link was asked from (an owner invite)", async () => {
    const better = client({ error: null });
    expect(
      await finishLink(better, LINK, "Harbour-1!", "/owner-invite/tok123456789012345678?join=1")
    ).toEqual({
      kind: "signed-in",
      href: "/after-sign-in?callbackUrl=%2Fowner-invite%2Ftok123456789012345678%3Fjoin%3D1",
    });
  });

  it("a used or expired link shows the expired card, and nothing signs in", async () => {
    const better = client({ error: { code: "INVALID_TOKEN", message: "Invalid token" } });
    expect(await finishLink(better, LINK, "Harbour-1!")).toEqual({ kind: "expired" });
    expect(better.calls).toEqual(["reset abc123 Harbour-1!"]);
  });

  it("a password Better Auth refuses says why", async () => {
    const better = client({
      error: { code: "PASSWORD_COMPROMISED", message: "Choose a password that hasn't leaked." },
    });
    expect(await finishLink(better, LINK, "Harbour-1!")).toEqual({
      kind: "message",
      text: "Choose a password that hasn't leaked.",
    });
  });

  it("a deactivated login is told so, by the code", async () => {
    const better = client({ error: null }, { error: { code: "BANNED_USER", message: "banned" } });
    expect(await finishLink(better, LINK, "Harbour-1!")).toEqual({
      kind: "message",
      text: DEACTIVATED_MESSAGE,
    });
  });

  it("saved but not signed in for another reason: sign in by hand", async () => {
    const better = client({ error: null }, { error: { code: "TOO_MANY_REQUESTS" } });
    expect(await finishLink(better, LINK, "Harbour-1!")).toEqual({ kind: "saved" });
  });
});
