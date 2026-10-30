import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { emailOTP } from "better-auth/plugins";
import { describe, expect, it, vi } from "vitest";

// auth.ts builds the app's own config at import; its database is only touched inside hooks.
vi.mock("@/database/client", () => ({ db: {}, pool: {} }));

const { forgetPhoneWhenProvenFromOutside } = await import("./auth");

const ORIGIN = "http://localhost:3000";

type Row = { email: string; emailVerified: boolean; phoneVerified: boolean };

/**
 * The rule in auth.ts (EMAIL_PROOF_PATHS), run by Better Auth 1.7.7 itself
 * on an in-memory store: an email confirmed from outside the account turns
 * phone_verified off in the same write; one confirmed while signed in as the
 * account leaves it. The customer link that follows reads that row.
 */
function setUp() {
  const store: Record<string, Record<string, unknown>[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  const codes = new Map<string, string>();
  let confirmLink = "";
  const auth = betterAuth({
    baseURL: ORIGIN,
    secret: "email-proof-test-secret-email-proof-test",
    database: memoryAdapter(store),
    advanced: { database: { generateId: "uuid" } },
    user: {
      additionalFields: {
        phoneVerified: { type: "boolean", required: false, defaultValue: false, input: false },
      },
      changeEmail: { enabled: true },
    },
    emailAndPassword: { enabled: true, autoSignIn: true },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ url }) => {
        confirmLink = url;
      },
    },
    databaseHooks: { user: { update: { before: forgetPhoneWhenProvenFromOutside } } },
    plugins: [
      emailOTP({
        sendVerificationOTP: async ({ email, otp, type }) => {
          codes.set(`${type}:${email}`, otp);
        },
      }),
    ],
  });

  const post = (path: string, body: unknown, cookie = "") =>
    auth.handler(
      new Request(`${ORIGIN}/api/auth${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN, cookie },
        body: JSON.stringify(body),
      })
    );
  const cookieFrom = (response: Response) =>
    response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";")[0])
      .join("; ");
  const row = (email: string) => store.user.find((u) => u.email === email) as Row | undefined;

  return {
    row,
    /** A password sign-up (email unconfirmed, signed in), then a phone verified on it, as phone sign-up leaves one. */
    async signUpWithPhone(email: string): Promise<{ cookie: string; link: string }> {
      const response = await post("/sign-up/email", {
        email,
        password: "a-long-password-1",
        name: "X",
      });
      row(email)!.phoneVerified = true;
      return { cookie: cookieFrom(response), link: confirmLink };
    },
    async signUp(email: string): Promise<string> {
      return cookieFrom(
        await post("/sign-up/email", { email, password: "a-long-password-1", name: "Y" })
      );
    },
    async signInWithEmailCode(email: string, cookie = ""): Promise<number> {
      await post("/email-otp/send-verification-otp", { email, type: "sign-in" });
      return (
        await post("/sign-in/email-otp", { email, otp: codes.get(`sign-in:${email}`) }, cookie)
      ).status;
    },
    async confirmWithEmailCode(email: string, cookie = ""): Promise<number> {
      await post("/email-otp/send-verification-otp", { email, type: "email-verification" }, cookie);
      const otp = codes.get(`email-verification:${email}`);
      return (await post("/email-otp/verify-email", { email, otp }, cookie)).status;
    },
    async open(link: string, cookie = ""): Promise<number> {
      return (await auth.handler(new Request(link, { headers: { origin: ORIGIN, cookie } })))
        .status;
    },
    /** The profile's email change from a signed-in, unconfirmed account: the link that confirms the new address. */
    async changeEmail(cookie: string, newEmail: string): Promise<string> {
      await post("/change-email", { newEmail }, cookie);
      return confirmLink;
    },
    async signInWithWrongCode(email: string): Promise<number> {
      await post("/email-otp/send-verification-otp", { email, type: "sign-in" });
      return (await post("/sign-in/email-otp", { email, otp: "000000" })).status;
    },
  };
}

describe("an email confirmed from outside the account", () => {
  it("an email-code sign-in into an unconfirmed account turns the phone off", async () => {
    const t = setUp();
    await t.signUpWithPhone("maria@example.com");
    expect(await t.signInWithEmailCode("maria@example.com")).toBe(200);
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: true, phoneVerified: false });
  });

  it("a wrong code changes nothing", async () => {
    const t = setUp();
    await t.signUpWithPhone("maria@example.com");
    expect(await t.signInWithWrongCode("maria@example.com")).not.toBe(200);
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: false, phoneVerified: true });
  });

  it("the confirm link opened signed out turns the phone off", async () => {
    const t = setUp();
    const { link } = await t.signUpWithPhone("maria@example.com");
    expect(await t.open(link)).toBe(302);
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: true, phoneVerified: false });
  });

  it("the email-change link opened signed out turns the phone off", async () => {
    const t = setUp();
    const { cookie } = await t.signUpWithPhone("pat@example.com");
    const link = await t.changeEmail(cookie, "maria@example.com");
    expect(await t.open(link)).toBe(302);
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: true, phoneVerified: false });
  });

  it("an email code typed signed in as someone else turns the phone off", async () => {
    const t = setUp();
    await t.signUpWithPhone("maria@example.com");
    const someoneElse = await t.signUp("sam@example.com");
    expect(await t.confirmWithEmailCode("maria@example.com", someoneElse)).toBe(200);
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: true, phoneVerified: false });
  });
});

describe("an email confirmed while signed in as the account", () => {
  it("the booking's email code step keeps the phone", async () => {
    const t = setUp();
    const { cookie } = await t.signUpWithPhone("maria@example.com");
    expect(await t.confirmWithEmailCode("maria@example.com", cookie)).toBe(200);
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: true, phoneVerified: true });
  });

  it("the email-change link opened in the same browser keeps the phone", async () => {
    const t = setUp();
    const { cookie } = await t.signUpWithPhone("pat@example.com");
    const link = await t.changeEmail(cookie, "pat.new@example.com");
    expect(await t.open(link, cookie)).toBe(302);
    expect(t.row("pat.new@example.com")).toMatchObject({
      emailVerified: true,
      phoneVerified: true,
    });
  });

  it("the confirm link opened in the same browser keeps the phone", async () => {
    const t = setUp();
    const { cookie, link } = await t.signUpWithPhone("maria@example.com");
    expect(await t.open(link, cookie)).toBe(302);
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: true, phoneVerified: true });
  });
});
