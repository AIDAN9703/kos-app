import { describe, expect, it, vi } from "vitest";
import { isClientModule, modulesReachedFrom } from "@/test/module-graph";
import { DEACTIVATED_CODE, DEACTIVATED_MESSAGE, isDeactivatedCode } from "./deactivated";

// The browser's code and password calls: only their error maps are read here.
vi.mock("@/shared/lib/auth/auth-client", () => ({ authClient: {} }));

const { codeErrorMessage } = await import("./client/email-code");
const { authErrorMessage } = await import("./client/email-auth");
const { googleErrorMessage } = await import("./client/google-error");

/**
 * One message for a deactivated login, whichever way they try to sign in,
 * mapped from Better Auth's code (BANNED_USER) and never from the server's
 * or the address bar's text.
 */

/** Better Auth's own default ban message: what a map reading `message` would show. */
const SERVER_TEXT =
  "You have been banned from this application. Please contact support if you believe this is an error.";

describe("the deactivated message", () => {
  it("says the account is deactivated and how to reach KOS Yachts", () => {
    expect(DEACTIVATED_MESSAGE).toBe(
      "This account has been deactivated. If you think that's a mistake, contact us at contact@kosyachts.com."
    );
    expect(DEACTIVATED_CODE).toBe("BANNED_USER");
    expect(isDeactivatedCode("BANNED_USER")).toBe(true);
    expect(isDeactivatedCode("banned")).toBe(false);
    expect(isDeactivatedCode(undefined)).toBe(false);
  });

  it("has no 'use client' line, nor has anything it imports, so the server config gets the text, not a client reference", () => {
    const reached = modulesReachedFrom("features/auth/deactivated.ts");
    expect(reached).toContain("features/messaging/templates/draft.ts");
    expect(reached.filter(isClientModule)).toEqual([]);
  });
});

describe("every web error map gives it for BANNED_USER, by the code only", () => {
  it("a code by email", () => {
    const banned = { code: "BANNED_USER", message: SERVER_TEXT, status: 403 };
    expect(codeErrorMessage(banned, "fallback")).toBe(DEACTIVATED_MESSAGE);
    expect(codeErrorMessage({ code: "INVALID_OTP", status: 400 }, "fallback")).toBe(
      "That code isn't right. Check the email and try again."
    );
  });

  it("a password", () => {
    const banned = { code: "BANNED_USER", message: SERVER_TEXT, status: 403 };
    expect(authErrorMessage(banned, "fallback")).toBe(DEACTIVATED_MESSAGE);
    expect(authErrorMessage({ code: "INVALID_EMAIL_OR_PASSWORD", status: 401 }, "fallback")).toBe(
      "That email and password don't match."
    );
  });

  it("Google's ?error=, shared by the sign-in panel and the sign-up form", () => {
    expect(googleErrorMessage("BANNED_USER")).toBe(DEACTIVATED_MESSAGE);
    expect(googleErrorMessage("account_not_linked")).toBe(
      "This email already has an account. Sign in with a code by email, then connect Google in Account settings."
    );
    // Anything else, including text someone put in the link, is the plain retry line.
    for (const code of ["banned", SERVER_TEXT, "state_mismatch"]) {
      expect(googleErrorMessage(code)).toBe("Google sign-in didn't work. Please try again.");
    }
    expect(googleErrorMessage(null)).toBeNull();
    expect(googleErrorMessage("")).toBeNull();
  });
});
