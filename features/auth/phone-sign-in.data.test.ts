import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  completePhoneSignUpFlow: vi.fn(),
  sendPhoneCodeFlow: vi.fn(),
  verifyPhoneCodeFlow: vi.fn(),
  getClientIp: vi.fn(),
  // Better Auth's tables, in memory: the text-code counts live in rateLimit.
  store: {
    user: [],
    session: [],
    account: [],
    verification: [],
    rateLimit: [],
  } as Record<string, Record<string, unknown>[]>,
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/features/auth/use-cases", () => ({
  completePhoneSignUpFlow: m.completePhoneSignUpFlow,
  sendPhoneCodeFlow: m.sendPhoneCodeFlow,
  verifyPhoneCodeFlow: m.verifyPhoneCodeFlow,
}));
vi.mock("@/shared/lib/utils/rate-limit", () => ({
  checkRateLimit: vi.fn(),
  getClientIp: m.getClientIp,
}));
// The app's Better Auth, as far as the door uses it: its adapter, on the memory store.
vi.mock("@/shared/lib/auth/auth", async () => {
  const { betterAuth } = await import("better-auth");
  const { memoryAdapter } = await import("better-auth/adapters/memory");
  return {
    auth: betterAuth({
      baseURL: "http://localhost:3000",
      secret: "phone-sign-in-test-secret-phone-sign-in",
      database: memoryAdapter(m.store),
      rateLimit: { storage: "database" },
    }),
  };
});

const { completeSignUp, sendSignInCode, verifySignInCode } = await import("./phone-sign-in.data");
const { createPhoneSignUpProof, verifyPhoneSignUpProof } = await import(
  "@/shared/lib/auth/phone-booking-proof"
);
const { codeSendKey } = await import("@/shared/lib/auth/code-limit");
const { tryKey } = await import("@/shared/lib/auth/try-limit");

const PROFILE = { firstName: "Ana", lastName: "Reyes", email: "ana@example.com" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("BETTER_AUTH_SECRET", "");
  vi.stubEnv("AUTH_SECRET", "test-auth-secret");
  m.getClientIp.mockResolvedValue("203.0.113.7");
  m.store.rateLimit.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("completeSignUp", () => {
  it("throttles a good proof by its signed id and by caller, then signs up", async () => {
    const proof = createPhoneSignUpProof("+13055550100");
    await completeSignUp(proof, PROFILE);
    expect(m.store.rateLimit.map((row) => row.key)).toEqual([
      tryKey("signup-proof", verifyPhoneSignUpProof(proof)!.id),
      tryKey("signup-caller", "203.0.113.7"),
    ]);
    expect(m.completePhoneSignUpFlow).toHaveBeenCalledOnce();
  });

  it("refuses a proof that doesn't verify before it becomes a limiter key", async () => {
    const madeUp = "x".repeat(100_000);
    await expect(completeSignUp(madeUp, PROFILE)).rejects.toThrow(
      "That code has expired. Request a new one."
    );
    expect(m.store.rateLimit).toEqual([]);
    expect(m.completePhoneSignUpFlow).not.toHaveBeenCalled();
  });

  it("stops at the limit without signing anyone up", async () => {
    const proof = createPhoneSignUpProof("+13055550100");
    for (let i = 0; i < 5; i += 1) await completeSignUp(proof, PROFILE);
    await expect(completeSignUp(proof, PROFILE)).rejects.toThrow("Too many attempts");
    expect(m.completePhoneSignUpFlow).toHaveBeenCalledTimes(5);
  });

  it("stops a caller at 10, whatever proofs they hold", async () => {
    for (let i = 0; i < 10; i += 1) {
      await completeSignUp(createPhoneSignUpProof(`+130555501${i}0`), PROFILE);
    }
    await expect(completeSignUp(createPhoneSignUpProof("+13055550199"), PROFILE)).rejects.toThrow(
      "Too many attempts"
    );
    expect(m.completePhoneSignUpFlow).toHaveBeenCalledTimes(10);
  });
});

describe("verifySignInCode", () => {
  it("allows 8 guesses at a number's code in 10 minutes, counted in the shared store", async () => {
    for (let i = 0; i < 8; i += 1) await verifySignInCode("(305) 555-0100", "000000");
    await expect(verifySignInCode("+13055550100", "000000")).rejects.toThrow("Too many attempts");
    expect(m.verifyPhoneCodeFlow).toHaveBeenCalledTimes(8);
  });
});

describe("sendSignInCode", () => {
  const TOO_MANY = "Too many verification attempts. Please try again in a few minutes.";
  const count = (key: string) => m.store.rateLimit.find((row) => row.key === key)?.count;

  it("texts 3 codes per number in 10 minutes, however it's typed, counted in the shared store", async () => {
    await sendSignInCode("(305) 555-0100");
    await sendSignInCode("+1 305 555 0100");
    await sendSignInCode("305.555.0100");
    expect(m.sendPhoneCodeFlow).toHaveBeenCalledTimes(3);
    expect(m.sendPhoneCodeFlow).toHaveBeenLastCalledWith("+13055550100");

    await expect(sendSignInCode("3055550100")).rejects.toThrow(TOO_MANY);
    expect(m.sendPhoneCodeFlow).toHaveBeenCalledTimes(3);
    expect(count(codeSendKey("phone", "+13055550100"))).toBe(3);
    expect(m.store.rateLimit.map((row) => String(row.key))).not.toContain("+13055550100");
  });

  it("each number has its own count", async () => {
    for (let i = 0; i < 3; i += 1) await sendSignInCode("3055550100");
    await expect(sendSignInCode("3055550100")).rejects.toThrow(TOO_MANY);
    await sendSignInCode("3055550199");
    expect(m.sendPhoneCodeFlow).toHaveBeenLastCalledWith("+13055550199");
  });

  it("10 per caller; a caller over its limit doesn't use up a number's count", async () => {
    for (let i = 0; i < 10; i += 1) await sendSignInCode(`30555501${String(i).padStart(2, "0")}`);
    await expect(sendSignInCode("3055550142")).rejects.toThrow(TOO_MANY);
    expect(m.sendPhoneCodeFlow).toHaveBeenCalledTimes(10);
    expect(count(codeSendKey("phone", "+13055550142"))).toBeUndefined();

    m.getClientIp.mockResolvedValue("198.51.100.4");
    await sendSignInCode("3055550142");
    expect(m.sendPhoneCodeFlow).toHaveBeenCalledTimes(11);
  });
});
