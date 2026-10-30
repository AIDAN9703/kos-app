import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  completePhoneSignUpFlow: vi.fn(),
  checkRateLimit: vi.fn(),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/features/auth/use-cases", () => ({
  completePhoneSignUpFlow: m.completePhoneSignUpFlow,
  sendPhoneCodeFlow: vi.fn(),
  verifyPhoneCodeFlow: vi.fn(),
}));
vi.mock("@/shared/lib/utils/rate-limit", () => ({
  checkRateLimit: m.checkRateLimit,
  getClientIp: async () => "203.0.113.7",
}));

const { completeSignUp } = await import("./phone-sign-in.data");
const { createPhoneSignUpProof, verifyPhoneSignUpProof } = await import(
  "@/shared/lib/auth/phone-booking-proof"
);

const PROFILE = { firstName: "Ana", lastName: "Reyes", email: "ana@example.com" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("BETTER_AUTH_SECRET", "");
  vi.stubEnv("AUTH_SECRET", "test-auth-secret");
  m.checkRateLimit.mockReturnValue({ allowed: true, retryAfterSeconds: 0 });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("completeSignUp", () => {
  it("throttles a good proof by its signed id and by caller, then signs up", async () => {
    const proof = createPhoneSignUpProof("+13055550100");
    await completeSignUp(proof, PROFILE);
    const keys = m.checkRateLimit.mock.calls.map(([key]) => key);
    expect(keys).toEqual([
      `signup-complete:proof:${verifyPhoneSignUpProof(proof)!.id}`,
      "signup-complete:ip:203.0.113.7",
    ]);
    expect(m.completePhoneSignUpFlow).toHaveBeenCalledOnce();
  });

  it("refuses a proof that doesn't verify before it becomes a limiter key", async () => {
    const madeUp = "x".repeat(100_000);
    await expect(completeSignUp(madeUp, PROFILE)).rejects.toThrow(
      "That code has expired. Request a new one."
    );
    expect(m.checkRateLimit).not.toHaveBeenCalled();
    expect(m.completePhoneSignUpFlow).not.toHaveBeenCalled();
  });

  it("stops at the limit without signing anyone up", async () => {
    m.checkRateLimit.mockReturnValueOnce({ allowed: false, retryAfterSeconds: 60 });
    await expect(completeSignUp(createPhoneSignUpProof("+13055550100"), PROFILE)).rejects.toThrow(
      "Too many attempts"
    );
    expect(m.completePhoneSignUpFlow).not.toHaveBeenCalled();
  });
});
