import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/auth/auth-client", () => ({ useSession: () => ({ data: null }) }));
vi.mock("@/features/profile/account.actions", () => ({ completeAccountDetails: vi.fn() }));
vi.mock("@/features/auth/components/SignInWays", () => ({ SignInWays: () => null }));
vi.mock("@/features/auth/components/VerifyEmailStep", () => ({ VerifyEmailStep: () => null }));

const { accountStep } = await import("./AccountDialog");

/** The booking page's pop-up: which step the browser's session puts it on. */
describe("accountStep", () => {
  const full = {
    emailVerified: true,
    firstName: "Maria",
    lastName: "Lopez",
    phoneNumber: "+13055550100",
  };

  it("a visitor signs in, once the browser knows they aren't signed in", () => {
    expect(accountStep(null, true)).toBe("loading");
    expect(accountStep(null, false)).toBe("sign-in");
  });

  it("an unconfirmed email comes before anything else (rule 2.2)", () => {
    expect(accountStep({ ...full, emailVerified: false }, false)).toBe("email");
    expect(accountStep({ ...full, emailVerified: false, phoneNumber: null }, false)).toBe("email");
  });

  it("then the name or the phone number the account lacks", () => {
    expect(accountStep({ ...full, phoneNumber: null }, false)).toBe("details");
    expect(accountStep({ ...full, lastName: null }, false)).toBe("details");
  });

  it("and with nothing left, the booking carries on", () => {
    expect(accountStep(full, false)).toBe("done");
  });
});
