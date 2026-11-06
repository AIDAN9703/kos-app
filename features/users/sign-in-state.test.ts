import { describe, expect, it } from "vitest";
import { passwordEmailFor, signInState, type LoginMarks } from "./sign-in-state";

/**
 * Which logins have signed in, read from the first sign-in recorded on each
 * and the marks each way in leaves, and the password email each gets.
 */

const login = (o: Partial<LoginMarks> = {}): LoginMarks => ({
  providers: [],
  emailVerified: false,
  phoneVerified: false,
  firstSignedInAt: null,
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

  it("a first sign-in recorded means it has signed in, once its confirmed email or phone is changed", () => {
    // A text-code guest with a new phone, or a code guest whose email an admin changed,
    // with no session left: the recorded first sign-in still shows it.
    const once = login({ firstSignedInAt: new Date("2026-11-06T15:00:00Z") });
    expect(signInState(once)).toBe("no-password");
    expect(passwordEmailFor({ ...once, deactivated: false })).toBe("choose-password");
  });

  it("the recorded first sign-in doesn't hide a password", () => {
    expect(
      signInState(
        login({ providers: ["credential"], firstSignedInAt: new Date("2026-11-06T15:00:00Z") })
      )
    ).toBe("password");
  });

  it("the other marks still count without it, should its write ever fail", () => {
    for (const marks of [
      login({ emailVerified: true }),
      login({ phoneVerified: true }),
      login({ providers: ["google"] }),
    ]) {
      expect(marks.firstSignedInAt).toBeNull();
      expect(signInState(marks)).toBe("no-password");
    }
  });

  it('reads "never" only with every mark absent', () => {
    expect(signInState(login())).toBe("never");
    const one: Partial<LoginMarks>[] = [
      { firstSignedInAt: new Date("2026-11-06T15:00:00Z") },
      { providers: ["google"] },
      { emailVerified: true },
      { phoneVerified: true },
    ];
    for (const mark of one) expect(signInState(login(mark))).not.toBe("never");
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
