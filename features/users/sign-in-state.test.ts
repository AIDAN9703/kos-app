import { describe, expect, it } from "vitest";
import { passwordEmailFor, signInState, type LoginMarks } from "./sign-in-state";

/**
 * Which logins have signed in, read from the marks each way in leaves, and
 * the password email each gets.
 */

const login = (o: Partial<LoginMarks> = {}): LoginMarks => ({
  providers: [],
  emailVerified: false,
  phoneVerified: false,
  hasSession: false,
  ...o,
});

describe("signInState", () => {
  it("a login an admin made, with no marks at all, has never signed in", () => {
    expect(signInState(login())).toBe("never");
  });

  it("a code by email, Google or a text code leaves a login with no password", () => {
    expect(signInState(login({ emailVerified: true }))).toBe("no-password");
    expect(signInState(login({ providers: ["google"], emailVerified: true }))).toBe("no-password");
    expect(signInState(login({ phoneVerified: true }))).toBe("no-password");
  });

  it("a password counts, confirmed or not (a password sign-up, an imported captain)", () => {
    expect(signInState(login({ providers: ["credential"] }))).toBe("password");
    expect(signInState(login({ providers: ["google", "credential"], emailVerified: true }))).toBe(
      "password"
    );
  });

  it("an account row of any kind means it has signed in, even with nothing confirmed", () => {
    expect(signInState(login({ providers: ["google"] }))).toBe("no-password");
  });

  it("a session means it has signed in, once its confirmed email or phone is changed", () => {
    // A text-code guest with a new phone, or a code guest whose email an admin changed.
    expect(signInState(login({ hasSession: true }))).toBe("no-password");
    expect(passwordEmailFor({ ...login({ hasSession: true }), deactivated: false })).toBe(
      "choose-password"
    );
  });
});

describe("passwordEmailFor", () => {
  it("sets up a login that hasn't signed in, offers a first password, or resets one", () => {
    expect(passwordEmailFor({ ...login(), deactivated: false })).toBe("setup");
    expect(passwordEmailFor({ ...login({ emailVerified: true }), deactivated: false })).toBe(
      "choose-password"
    );
    expect(
      passwordEmailFor({
        ...login({ providers: ["google"], emailVerified: true }),
        deactivated: false,
      })
    ).toBe("choose-password");
    expect(passwordEmailFor({ ...login({ providers: ["credential"] }), deactivated: false })).toBe(
      "reset"
    );
  });

  it("sends a deactivated login nothing, whatever it is", () => {
    for (const marks of [
      login(),
      login({ emailVerified: true }),
      login({ providers: ["credential"], emailVerified: true }),
    ]) {
      expect(passwordEmailFor({ ...marks, deactivated: true })).toBeNull();
    }
  });
});
