import { randomUUID } from "node:crypto";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { isAPIError } from "better-auth/api";
import { eq, inArray, like } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { accounts, authVerifications, rateLimits, sessions, users } from "@/database/schema";

/**
 * The sign-in code limits (code-limit.ts) against the real rate_limit table:
 * 3 emailed codes per address per 10 minutes through the app's Better Auth
 * (its before hook), one count however many servers ask (two adapters on
 * one database), sends at once can't share the last place, and the texted
 * codes' limits per number and per caller in the same table. No code leaves:
 * the account emails are recorded and the text itself isn't sent.
 */

const emailed = vi.hoisted(() => [] as { to: { address: string } }[]);
vi.mock("@/features/messaging/send", () => ({
  sendNow: async (message: { to: { address: string } }) => {
    emailed.push(message);
    return true;
  },
}));
vi.mock("@vercel/functions", () => ({ waitUntil: (work: Promise<unknown>) => work }));
// The text: only the limits in front of it run.
const texted = vi.hoisted(() => [] as string[]);
vi.mock("@/features/auth/use-cases", () => ({
  sendPhoneCodeFlow: async (phone: string) => {
    texted.push(phone);
  },
  verifyPhoneCodeFlow: async () => {
    throw new Error("not in this test");
  },
  completePhoneSignUpFlow: async () => {
    throw new Error("not in this test");
  },
}));
const caller = vi.hoisted(() => ({ ip: "203.0.113.9" }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": caller.ip }),
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));

const { auth } = await import("@/shared/lib/auth/auth");
const { CODES_PER_ADDRESS, codeSendKey, takeSend } = await import("@/shared/lib/auth/code-limit");
const { sendSignInCode } = await import("@/features/auth/phone-sign-in.data");

const tag = randomUUID().slice(0, 8);
const address = (who: string) => `code-limit-${tag}-${who}@example.com`;
const keys: string[] = [];
const keyOf = (...args: Parameters<typeof codeSendKey>) => {
  const key = codeSendKey(...args);
  keys.push(key);
  return key;
};

/** Another server's adapter on the same database. */
const anotherServer = () =>
  drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: users,
      session: sessions,
      account: accounts,
      verification: authVerifications,
      rateLimit: rateLimits,
    },
  })(auth.options);

/** A sign-in code asked for on the server (Better Auth's hooks run; its per-caller limiter doesn't). */
async function askForCode(email: string): Promise<{ status: number; message?: string }> {
  try {
    await auth.api.sendVerificationOTP({ body: { email, type: "sign-in" } });
    return { status: 200 };
  } catch (error) {
    if (!isAPIError(error)) throw error;
    return { status: error.statusCode, message: error.message };
  }
}

const row = async (key: string) =>
  (await db.select().from(rateLimits).where(eq(rateLimits.key, key)))[0];

afterAll(async () => {
  await db.delete(rateLimits).where(inArray(rateLimits.key, keys));
  await db
    .delete(authVerifications)
    .where(like(authVerifications.identifier, `%code-limit-${tag}-%`));
});

describe("emailed codes per address", () => {
  it("3 in 10 minutes, the 4th is a 429 and sends nothing, kept hashed in rate_limit", async () => {
    const email = address("maria");
    const key = keyOf("email", email);
    for (let i = 0; i < 3; i += 1) expect((await askForCode(email)).status).toBe(200);
    expect(emailed.filter((m) => m.to.address === email)).toHaveLength(3);

    expect(await askForCode(email.toUpperCase())).toEqual({
      status: 429,
      message: "Too many requests. Please try again later.",
    });
    expect(emailed.filter((m) => m.to.address === email)).toHaveLength(3);
    expect(await row(key)).toMatchObject({ key, count: 3 });
    expect(key).not.toContain("maria");

    // Another address isn't held up by this one.
    expect((await askForCode(address("sam"))).status).toBe(200);
    keyOf("email", address("sam"));
  });

  it("is one count across servers", async () => {
    const email = address("lee");
    const key = keyOf("email", email);
    const other = anotherServer();
    expect((await askForCode(email)).status).toBe(200);
    expect(await takeSend(other, key, CODES_PER_ADDRESS)).toEqual({ allowed: true });
    expect((await askForCode(email)).status).toBe(200);
    expect(await takeSend(other, key, CODES_PER_ADDRESS)).toMatchObject({ allowed: false });
    expect((await askForCode(email)).status).toBe(429);
    expect(await row(key)).toMatchObject({ count: 3 });
  });

  it("sends at once from two servers take exactly 3 places", async () => {
    const key = keyOf("email", address("rush"));
    const servers = [(await auth.$context).adapter, anotherServer()];
    const decisions = await Promise.all(
      Array.from({ length: 8 }, (_, i) => takeSend(servers[i % 2], key, CODES_PER_ADDRESS))
    );
    expect(decisions.filter((d) => d.allowed)).toHaveLength(3);
    expect(await row(key)).toMatchObject({ count: 3 });
  });
});

describe("texted codes", () => {
  const TOO_MANY = "Too many verification attempts. Please try again in a few minutes.";
  const number = `+1305${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;

  it("3 per number in 10 minutes, in rate_limit", async () => {
    caller.ip = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
    keyOf("phone-caller", caller.ip);
    const key = keyOf("phone", number);
    for (let i = 0; i < 3; i += 1) await sendSignInCode(number);
    await expect(sendSignInCode(number)).rejects.toThrow(TOO_MANY);
    expect(texted.filter((phone) => phone === number)).toHaveLength(3);
    expect(await row(key)).toMatchObject({ count: 3 });
  });

  it("10 per caller", async () => {
    caller.ip = `192.0.2.${Math.floor(Math.random() * 200) + 1}`;
    const callerKey = keyOf("phone-caller", caller.ip);
    const block = String(Math.floor(Math.random() * 900) + 100);
    const numbers = Array.from(
      { length: 11 },
      (_, i) => `+1786${block}${String(i).padStart(4, "0")}`
    );
    for (const phone of numbers) keyOf("phone", phone);
    for (const phone of numbers.slice(0, 10)) await sendSignInCode(phone);
    await expect(sendSignInCode(numbers[10])).rejects.toThrow(TOO_MANY);
    expect(await row(callerKey)).toMatchObject({ count: 10 });
    expect(await row(codeSendKey("phone", numbers[10]))).toBeUndefined();
  });
});
