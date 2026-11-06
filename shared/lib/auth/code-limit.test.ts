import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CODES_PER_ADDRESS, codeSendKey, takeSend, TEXT_CODES_PER_CALLER } from "./code-limit";

// auth.ts builds the app's own config at import; nothing here reaches its database.
vi.mock("@/database/client", () => ({ db: {}, pool: {} }));
vi.mock("@/features/messaging/send", () => ({ sendNow: vi.fn() }));
vi.mock("@vercel/functions", () => ({ waitUntil: (work: Promise<unknown>) => work }));

const { auth } = await import("./auth");

/** One shared store, and a server on it: each call is another server's adapter. */
function setUp() {
  const store: Record<string, Record<string, unknown>[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
    rateLimit: [],
  };
  const server = async () =>
    (
      await betterAuth({
        baseURL: "http://localhost:3000",
        secret: "code-limit-test-secret-code-limit-test",
        database: memoryAdapter(store),
        rateLimit: { storage: "database" },
      }).$context
    ).adapter;
  return { store, server };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("codeSendKey", () => {
  it("is the kind and a hash of the value, trimmed and lowercased", () => {
    const key = codeSendKey("email", "maria@example.com");
    expect(key).toMatch(/^code-send:email:[\w-]{43}$/);
    expect(key).not.toContain("maria");
    expect(codeSendKey("email", "  Maria@Example.COM ")).toBe(key);
    expect(codeSendKey("email", "sam@example.com")).not.toBe(key);
  });

  it("keeps each kind apart", () => {
    expect(codeSendKey("phone", "+13055550100")).toMatch(/^code-send:phone:/);
    expect(codeSendKey("phone-caller", "+13055550100")).toMatch(/^code-send:phone-caller:/);
    expect(codeSendKey("phone", "x")).not.toBe(codeSendKey("phone-caller", "x"));
  });
});

describe("takeSend", () => {
  it("allows 3 in 10 minutes, then refuses without counting, until the window is up", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-06T12:00:00Z"));
    const { store, server } = setUp();
    const adapter = await server();
    const key = codeSendKey("email", "maria@example.com");

    for (let i = 0; i < 3; i += 1) {
      vi.advanceTimersByTime(60_000);
      expect(await takeSend(adapter, key, CODES_PER_ADDRESS)).toEqual({ allowed: true });
    }
    // The window started at the first send (12:01), so 7 minutes are left at 12:04.
    vi.advanceTimersByTime(60_000);
    expect(await takeSend(adapter, key, CODES_PER_ADDRESS)).toEqual({
      allowed: false,
      retryAfter: 7 * 60,
    });
    expect(await takeSend(adapter, key, CODES_PER_ADDRESS)).toMatchObject({ allowed: false });
    expect(store.rateLimit).toEqual([expect.objectContaining({ key, count: 3 })]);

    vi.setSystemTime(new Date("2026-11-06T12:11:00Z"));
    expect(await takeSend(adapter, key, CODES_PER_ADDRESS)).toEqual({ allowed: true });
    expect(store.rateLimit).toEqual([
      expect.objectContaining({ key, count: 1, lastRequest: Date.parse("2026-11-06T12:11:00Z") }),
    ]);
  });

  it("each key has its own count", async () => {
    const { server } = setUp();
    const adapter = await server();
    const maria = codeSendKey("email", "maria@example.com");
    for (let i = 0; i < 3; i += 1) await takeSend(adapter, maria, CODES_PER_ADDRESS);
    expect(await takeSend(adapter, maria, CODES_PER_ADDRESS)).toMatchObject({ allowed: false });
    expect(
      await takeSend(adapter, codeSendKey("email", "sam@example.com"), CODES_PER_ADDRESS)
    ).toEqual({ allowed: true });
  });

  it("one count across servers, and sends at once can't share the last place", async () => {
    const { store, server } = setUp();
    const [one, two] = [await server(), await server()];
    const key = codeSendKey("phone", "+13055550100");
    expect(await takeSend(one, key, CODES_PER_ADDRESS)).toEqual({ allowed: true });
    expect(await takeSend(two, key, CODES_PER_ADDRESS)).toEqual({ allowed: true });
    const atOnce = await Promise.all(
      [one, two, one, two].map((adapter) => takeSend(adapter, key, CODES_PER_ADDRESS))
    );
    expect(atOnce.filter((d) => d.allowed)).toHaveLength(1);
    expect(store.rateLimit).toEqual([expect.objectContaining({ key, count: 3 })]);
  });
});

describe("Better Auth's per-caller limits on email codes", () => {
  it("are a looser backstop: 20 sent and 30 tries per 10 minutes", () => {
    const rules = auth.options.rateLimit.customRules;
    expect(rules["/email-otp/send-verification-otp"]).toEqual({ window: 600, max: 20 });
    expect(rules["/sign-in/email-otp"]).toEqual({ window: 600, max: 30 });
    expect(rules["/email-otp/verify-email"]).toEqual({ window: 600, max: 5 });
  });

  it("outlast every code count: Better Auth deletes rows older than its longest window", () => {
    const windows = Object.values(auth.options.rateLimit.customRules).flatMap((rule) =>
      typeof rule === "object" ? [rule.window] : []
    );
    for (const limit of [CODES_PER_ADDRESS, TEXT_CODES_PER_CALLER]) {
      expect(limit.window).toBeLessThanOrEqual(Math.max(...windows));
    }
  });
});
