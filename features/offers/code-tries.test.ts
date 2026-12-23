import { beforeEach, describe, expect, it, vi } from "vitest";
import { RuleError } from "@/shared/lib/errors";

/** The limit on trying codes, on the real rate limiter, with each test on its own address. */
const m = vi.hoisted(() => ({ ip: "" }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": m.ip }),
}));

const { BOOK_WITHOUT_IT, codeTried, mayTryCode, withCodeTry } = await import("./code-tries");

let address = 0;
beforeEach(() => {
  address += 1;
  m.ip = `203.0.113.${address}`;
});

/** One code asked, as a price does. */
const ask = async (code: string, real: boolean) => {
  const allowed = await mayTryCode();
  if (allowed) await codeTried(code, real);
  return allowed;
};

const refusedFor = (code: string) => async () => {
  throw new RuleError([{ code, message: "No.", hard: true }]);
};

describe("trying codes", () => {
  it("allows ten wrong ones, then none", async () => {
    for (let n = 1; n <= 10; n += 1) {
      expect(await ask(`WRONG${n}`, false), `try ${n}`).toBe(true);
    }
    expect(await mayTryCode()).toBe(false);
  });

  it("allows no more than ten when they're all sent at once", async () => {
    const asked = await Promise.all(Array.from({ length: 200 }, () => mayTryCode()));
    expect(asked.filter(Boolean)).toHaveLength(10);
  });

  it("counts the same wrong code once, however often a price is asked with it", async () => {
    for (let n = 1; n <= 50; n += 1) {
      expect(await ask(n % 2 ? "HOLIDAYS" : " holidays ", false), `ask ${n}`).toBe(true);
    }
  });

  it("lets a code that works be asked again at every change", async () => {
    for (let n = 1; n <= 181; n += 1) expect(await ask("HOLIDAY", true), `ask ${n}`).toBe(true);
    expect(await mayTryCode()).toBe(false);
  });

  it("counts each address on its own", async () => {
    for (let n = 1; n <= 11; n += 1) await ask(`WRONG${n}`, false);
    expect(await mayTryCode()).toBe(false);
    m.ip = "198.51.100.9";
    expect(await mayTryCode()).toBe(true);
  });
});

describe("withCodeTry", () => {
  it("counts a booking's wrong code as a wrong try, then says how to book without one", async () => {
    for (let n = 1; n <= 10; n += 1) {
      await expect(withCodeTry(`WRONG${n}`, refusedFor("OFFER_NOT_VALID"))).rejects.toThrow("No.");
    }
    const book = vi.fn();
    await expect(withCodeTry("HOLIDAY", book)).rejects.toThrow(BOOK_WITHOUT_IT);
    expect(book).not.toHaveBeenCalled();
  });

  it("doesn't count any other refusal against them", async () => {
    for (let n = 1; n <= 20; n += 1) {
      await expect(withCodeTry("HOLIDAY", refusedFor("OFFER_USED_UP"))).rejects.toThrow("No.");
    }
    expect(await withCodeTry("HOLIDAY", async () => "booked")).toBe("booked");
  });

  it("never holds up a booking without a code", async () => {
    for (let n = 1; n <= 11; n += 1) await ask(`WRONG${n}`, false);
    expect(await mayTryCode()).toBe(false);
    expect(await withCodeTry(null, async () => "booked")).toBe("booked");
    expect(await withCodeTry(undefined, async () => "booked")).toBe("booked");
  });
});
