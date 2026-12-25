import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  down: false,
  store: {
    user: [],
    session: [],
    account: [],
    verification: [],
    rateLimit: [],
  } as Record<string, Record<string, unknown>[]>,
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("./auth", async () => {
  const { betterAuth } = await import("better-auth");
  const { memoryAdapter } = await import("better-auth/adapters/memory");
  const real = betterAuth({
    baseURL: "http://localhost:3000",
    secret: "try-limit-test-secret-try-limit-test",
    database: memoryAdapter(m.store),
    rateLimit: { storage: "database" },
  });
  return {
    auth: {
      get $context() {
        return m.down ? Promise.reject(new Error("database unreachable")) : real.$context;
      },
    },
  };
});

const { takeTry, tryKey } = await import("./try-limit");

const TWICE = { window: 600, max: 2 };

beforeEach(() => {
  m.down = false;
  m.store.rateLimit.length = 0;
  vi.restoreAllMocks();
});

describe("takeTry", () => {
  it("allows the limit, then refuses, for that caller only", async () => {
    expect(await takeTry("form", "203.0.113.7", TWICE)).toBe(true);
    expect(await takeTry("form", "203.0.113.7", TWICE)).toBe(true);
    expect(await takeTry("form", "203.0.113.7", TWICE)).toBe(false);
    expect(await takeTry("form", "203.0.113.8", TWICE)).toBe(true);
    expect(await takeTry("other", "203.0.113.7", TWICE)).toBe(true);
  });

  it("keeps who tried as a hash", async () => {
    await takeTry("inquiry-email", "Maria@Example.com ", TWICE);
    expect(m.store.rateLimit).toHaveLength(1);
    expect(JSON.stringify(m.store.rateLimit)).not.toMatch(/maria/i);
    expect(tryKey("inquiry-email", "maria@example.com")).toBe(m.store.rateLimit[0]?.key);
  });

  it("counts on this server alone while the database can't be reached", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    m.down = true;
    expect(await takeTry("down", "203.0.113.9", TWICE)).toBe(true);
    expect(await takeTry("down", "203.0.113.9", TWICE)).toBe(true);
    expect(await takeTry("down", "203.0.113.9", TWICE)).toBe(false);
  });
});
