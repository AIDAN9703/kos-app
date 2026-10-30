import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { phoneBookingPlugin } from "./phone-booking-plugin";
import {
  createPhoneBookingProof,
  createPhoneSignUpProof,
  verifyPhoneSignUpProof,
} from "./phone-booking-proof";

const PHONE = "+13055550100";

/** A table that refuses a second row with the same id, as Postgres's primary key does. */
class Table extends Array<Record<string, unknown>> {
  override push(...rows: Record<string, unknown>[]): number {
    for (const row of rows) {
      if (this.some((r) => r.id === row.id))
        throw new Error("duplicate key value violates unique constraint");
    }
    return super.push(...rows);
  }
}

function setUp() {
  const store = {
    user: new Table(),
    session: new Table(),
    account: new Table(),
    verification: new Table(),
  };
  const auth = betterAuth({
    baseURL: "http://localhost:3000",
    secret: "phone-plugin-test-secret-phone-plugin-test",
    database: memoryAdapter(store),
    advanced: { database: { generateId: "uuid" } },
    plugins: [phoneBookingPlugin()],
  });
  const spend = async (proof: string) =>
    (await auth.api.spendPhoneSignUpProof({ body: { proof } })).spent;
  const giveBack = (proof: string) => auth.api.returnPhoneSignUpProof({ body: { proof } });
  return { store, spend, giveBack };
}

beforeEach(() => {
  vi.stubEnv("BETTER_AUTH_SECRET", "");
  vi.stubEnv("AUTH_SECRET", "test-auth-secret");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a phone sign-up proof", () => {
  it("is spent once, marked with its own id until it expires", async () => {
    const t = setUp();
    const proof = createPhoneSignUpProof(PHONE);
    const proven = verifyPhoneSignUpProof(proof)!;
    expect(await t.spend(proof)).toBe(true);
    expect(await t.spend(proof)).toBe(false);
    expect(t.store.verification).toHaveLength(1);
    expect(t.store.verification[0]).toMatchObject({
      id: proven.id,
      identifier: `phone-signup-proof:${proven.id}`,
      expiresAt: proven.expiresAt,
    });
  });

  it("is spent once when the same proof arrives many times at once", async () => {
    const t = setUp();
    const proof = createPhoneSignUpProof(PHONE);
    const results = await Promise.all(Array.from({ length: 8 }, () => t.spend(proof)));
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("can be given back after a try that signed nobody in, and spent again", async () => {
    const t = setUp();
    const proof = createPhoneSignUpProof(PHONE);
    expect(await t.spend(proof)).toBe(true);
    await t.giveBack(proof);
    expect(t.store.verification).toHaveLength(0);
    expect(await t.spend(proof)).toBe(true);
  });

  it("is its own: spending one leaves the next code's proof alone", async () => {
    const t = setUp();
    expect(await t.spend(createPhoneSignUpProof(PHONE))).toBe(true);
    expect(await t.spend(createPhoneSignUpProof(PHONE))).toBe(true);
  });

  it("can't be spent when it isn't a good sign-up proof", async () => {
    const t = setUp();
    expect(await t.spend(createPhoneBookingProof("user-1", PHONE))).toBe(false);
    expect(await t.spend("not a proof")).toBe(false);
    expect(t.store.verification).toHaveLength(0);
  });
});
