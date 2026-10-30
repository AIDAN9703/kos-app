import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { authSecret } from "./auth-secret";
import {
  createPhoneBookingProof,
  createPhoneSignUpProof,
  verifyPhoneBookingProof,
  verifyPhoneSignUpProof,
} from "./phone-booking-proof";

const PHONE = "+13055550100";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

beforeEach(() => {
  vi.stubEnv("BETTER_AUTH_SECRET", "");
  vi.stubEnv("AUTH_SECRET", "test-auth-secret");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("authSecret", () => {
  it("reads BETTER_AUTH_SECRET first, then AUTH_SECRET", () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "better");
    expect(authSecret()).toBe("better");
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    expect(authSecret()).toBe("test-auth-secret");
  });

  it("ignores NEXTAUTH_SECRET and counts an empty value as unset", () => {
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("NEXTAUTH_SECRET", "old");
    expect(authSecret()).toBeUndefined();
  });
});

describe("the sign-in proof", () => {
  it("names the account and the number", () => {
    const proof = createPhoneBookingProof("user-1", PHONE);
    expect(verifyPhoneBookingProof(proof)).toEqual({ userId: "user-1", phone: PHONE });
  });

  it("lasts 5 minutes", () => {
    vi.useFakeTimers({ now: new Date("2026-10-30T12:00:00Z") });
    const proof = createPhoneBookingProof("user-1", PHONE);
    vi.setSystemTime(new Date("2026-10-30T12:04:59Z"));
    expect(verifyPhoneBookingProof(proof)).not.toBeNull();
    vi.setSystemTime(new Date("2026-10-30T12:05:01Z"));
    expect(verifyPhoneBookingProof(proof)).toBeNull();
  });
});

describe("the sign-up proof", () => {
  it("names the number, an id to spend once, and when it stops working", () => {
    vi.useFakeTimers({ now: new Date("2026-10-30T12:00:00Z") });
    const proven = verifyPhoneSignUpProof(createPhoneSignUpProof(PHONE));
    expect(proven?.phone).toBe(PHONE);
    expect(proven?.id).toMatch(UUID);
    expect(proven?.expiresAt).toEqual(new Date("2026-10-30T12:15:00Z"));
  });

  it("gets a new id each time a code is checked", () => {
    const first = verifyPhoneSignUpProof(createPhoneSignUpProof(PHONE));
    const second = verifyPhoneSignUpProof(createPhoneSignUpProof(PHONE));
    expect(first?.id).not.toBe(second?.id);
  });

  it("lasts 15 minutes", () => {
    vi.useFakeTimers({ now: new Date("2026-10-30T12:00:00Z") });
    const proof = createPhoneSignUpProof(PHONE);
    vi.setSystemTime(new Date("2026-10-30T12:14:59Z"));
    expect(verifyPhoneSignUpProof(proof)).not.toBeNull();
    vi.setSystemTime(new Date("2026-10-30T12:15:01Z"));
    expect(verifyPhoneSignUpProof(proof)).toBeNull();
  });
});

describe("every proof", () => {
  it("never stands in for the other kind", () => {
    expect(verifyPhoneSignUpProof(createPhoneBookingProof("user-1", PHONE))).toBeNull();
    expect(verifyPhoneBookingProof(createPhoneSignUpProof(PHONE))).toBeNull();
  });

  it("is refused once changed, or signed with another secret", () => {
    const proof = createPhoneSignUpProof(PHONE);
    const decoded = Buffer.from(proof, "base64url").toString("utf8");
    const forged = Buffer.from(decoded.replace(PHONE, "+13055550199")).toString("base64url");
    expect(verifyPhoneSignUpProof(forged)).toBeNull();
    expect(verifyPhoneSignUpProof("not a proof")).toBeNull();

    vi.stubEnv("BETTER_AUTH_SECRET", "another-secret");
    expect(verifyPhoneSignUpProof(proof)).toBeNull();
  });

  it("signs with the shared auth secret, and refuses to sign without one", () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "better");
    const proof = createPhoneSignUpProof(PHONE);
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    vi.stubEnv("AUTH_SECRET", "better");
    expect(verifyPhoneSignUpProof(proof)?.phone).toBe(PHONE);

    vi.stubEnv("AUTH_SECRET", "");
    expect(() => createPhoneSignUpProof(PHONE)).toThrow(/BETTER_AUTH_SECRET/);
  });
});
