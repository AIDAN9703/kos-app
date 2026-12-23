import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The news page's form, from the action down to the use case it runs, with
 * the database faked: what it records, and that its answer never says
 * anything about an address. What the use case then does with an unsubscribe
 * is in features/customers/use-cases/customers.test.ts.
 */
const request = vi.hoisted(() => ({ ip: "203.0.113.1" }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": request.ip }),
}));
vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: vi.fn() }));

const { runUseCase } = await import("@/shared/lib/use-case");
const { findOrCreateCustomer } = await import("@/features/customers/use-cases");
const { joinNewsAction } = await import("./news-signup.actions");

const ran = vi.mocked(runUseCase);
const ON_IT = { success: true, data: null, message: "Thanks. You're on the list." };

let n = 0;
const join = (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return joinNewsAction(null, form);
};

beforeEach(() => {
  ran.mockReset();
  // A connection of its own: the limiter remembers every test's sends.
  request.ip = `198.51.100.${++n}`;
});

describe("the news page's form", () => {
  it("records the address and where it came from, as the website", async () => {
    expect(await join({ email: "  Robin@Example.COM ", website: "" })).toEqual(ON_IT);
    expect(ran).toHaveBeenCalledTimes(1);
    const [useCase, input, actor] = ran.mock.calls[0]!;
    expect(useCase).toBe(findOrCreateCustomer);
    expect(input).toEqual({
      name: "",
      email: "robin@example.com",
      source: "news",
      marketingConsent: { given: true, source: "news form" },
    });
    expect(actor).toEqual({ kind: "SYSTEM", reason: "website form: news" });
  });

  it("never records a yes to texts", async () => {
    await join({ email: "robin@example.com", smsConsent: "true", phone: "305-555-0100" });
    expect(ran.mock.calls[0]![1]).not.toHaveProperty("smsConsent");
    expect(ran.mock.calls[0]![1]).not.toHaveProperty("phone");
  });

  it("gives the same answer whatever it found", async () => {
    const found = [
      { customerId: "a", created: true, matchedBy: null },
      { customerId: "b", created: false, matchedBy: "EMAIL" },
    ];
    for (const result of found) {
      ran.mockResolvedValueOnce(result);
      expect(await join({ email: "dana@example.com" })).toEqual(ON_IT);
    }
    // Joining over and over reads the same too: one address has no limit of its own.
    for (let i = 0; i < 4; i += 1) {
      request.ip = `198.51.100.${++n}`;
      expect(await join({ email: "dana@example.com" })).toEqual(ON_IT);
    }
  });

  it("answers a bot, a booking site's address and a stand-in the same, and saves nothing", async () => {
    const attempts: Record<string, string>[] = [
      { email: "robin@example.com", website: "https://spam.test" },
      { email: "guest42@relay.boatsetter.com" },
      { email: "x9@guest.airbnb.com" },
      { email: "abc@kos.placeholder" },
    ];
    for (const fields of attempts) {
      request.ip = `198.51.100.${++n}`;
      expect(await join(fields)).toEqual(ON_IT);
    }
    expect(ran).not.toHaveBeenCalled();
  });

  it("asks for an email it can use", async () => {
    for (const [email, message] of [
      ["", "Enter your email address."],
      ["robin", "Please enter a valid email address"],
      [`${"x".repeat(250)}@example.com`, "That email address is too long."],
    ]) {
      const answer = await join({ email });
      expect(answer.success).toBe(false);
      expect(answer.fieldErrors?.email?.[0]).toBe(message);
    }
    expect((await join({})).fieldErrors?.email).toEqual(["Enter your email address."]);
    expect(ran).not.toHaveBeenCalled();
  });

  it("asks one connection to wait after five, whatever the address", async () => {
    for (let i = 0; i < 5; i += 1)
      expect(await join({ email: `sam${i}@example.com` })).toEqual(ON_IT);
    expect(await join({ email: "sam5@example.com" })).toEqual({
      success: false,
      error: "You've sent a few already. Please try again in a few minutes.",
    });
    expect(ran).toHaveBeenCalledTimes(5);
  });

  it("never says they're on the list when saving failed", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    ran.mockRejectedValueOnce(new Error("connection lost"));
    expect(await join({ email: "robin@example.com" })).toEqual({
      success: false,
      error: "We couldn't add you just now. Please try again.",
    });
    log.mockRestore();
  });
});
