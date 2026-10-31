import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { createEmailVerificationToken } from "better-auth/api";
import { emailOTP } from "better-auth/plugins";
import { describe, expect, it, vi } from "vitest";

// auth.ts builds the app's own config at import; its database is only touched inside hooks.
vi.mock("@/database/client", () => ({ db: {}, pool: {} }));

const { beforeAuthHook, forgetPhoneWhenProvenFromOutside } = await import("./auth");
const { isEmailChangeToken, readEmailLinkToken } = await import("./verification-token");

const ORIGIN = "http://localhost:3000";
const SECRET = "email-proof-test-secret-email-proof-test";

type Row = { email: string; emailVerified: boolean; phoneVerified: boolean };

/**
 * The app's own hooks from auth.ts, run by Better Auth 1.7.7 itself on an
 * in-memory store, with the app's email settings:
 * - an email is confirmed only by a code typed while signed in as that
 *   account; a plain "confirm my email" link is refused (beforeAuthHook);
 * - an email confirmed from outside the account turns phone_verified off in
 *   the same write; one confirmed while signed in as the account leaves it
 *   (forgetPhoneWhenProvenFromOutside). The customer link that follows reads
 *   that row.
 */
function setUp() {
  const store: Record<string, Record<string, unknown>[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  const codes = new Map<string, string>();
  const linksSent: string[] = [];
  const approvalsSent: string[] = [];
  const auth = betterAuth({
    baseURL: ORIGIN,
    secret: SECRET,
    database: memoryAdapter(store),
    advanced: { database: { generateId: "uuid" } },
    user: {
      additionalFields: {
        phoneVerified: { type: "boolean", required: false, defaultValue: false, input: false },
      },
      // As auth.ts: a confirmed account approves the change from its current address first.
      changeEmail: {
        enabled: true,
        sendChangeEmailConfirmation: async ({ url }) => {
          approvalsSent.push(url);
        },
      },
    },
    emailAndPassword: { enabled: true, autoSignIn: true },
    emailVerification: {
      sendOnSignUp: false,
      autoSignInAfterVerification: false,
      sendVerificationEmail: async ({ url }) => {
        linksSent.push(url);
      },
    },
    hooks: { before: beforeAuthHook },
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
    linksSent,
    approvalsSent,
    sessionCount: () => store.session.length,
    /** A password sign-up (email unconfirmed, signed in), then a phone verified on it, as phone sign-up leaves one. */
    async signUpWithPhone(email: string): Promise<string> {
      const response = await post("/sign-up/email", {
        email,
        password: "a-long-password-1",
        name: "X",
      });
      row(email)!.phoneVerified = true;
      return cookieFrom(response);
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
    /** Asks for a code to confirm `email`; the status, and the code if one went out. */
    async askForConfirmCode(
      email: string,
      cookie = ""
    ): Promise<{ status: number; code?: string }> {
      codes.delete(`email-verification:${email}`);
      const response = await post(
        "/email-otp/send-verification-otp",
        { email, type: "email-verification" },
        cookie
      );
      return { status: response.status, code: codes.get(`email-verification:${email}`) };
    },
    /** Types a code to confirm `email`; the response. */
    typeConfirmCode(email: string, otp: string | undefined, cookie = ""): Promise<Response> {
      return post("/email-otp/verify-email", { email, otp }, cookie);
    },
    open(link: string, cookie = ""): Promise<Response> {
      return auth.handler(new Request(link, { headers: { origin: ORIGIN, cookie } }));
    },
    /** A plain "Confirm my email" link as Better Auth made them before this change. */
    async oldConfirmLink(email: string): Promise<string> {
      const token = await createEmailVerificationToken(SECRET, email);
      return `${ORIGIN}/api/auth/verify-email?token=${token}&callbackURL=${encodeURIComponent("/")}`;
    },
    /** The profile's email change from a signed-in, unconfirmed account: the link that confirms the new address. */
    async changeEmail(cookie: string, newEmail: string): Promise<string> {
      await post("/change-email", { newEmail }, cookie);
      return linksSent.at(-1) ?? "";
    },
    async signInWithWrongCode(email: string): Promise<number> {
      await post("/email-otp/send-verification-otp", { email, type: "sign-in" });
      return (await post("/sign-in/email-otp", { email, otp: "000000" })).status;
    },
  };
}

/** The token in an emailed link. */
const tokenIn = (link: string) => new URL(link).searchParams.get("token");

/** The refusal's body: a stable code and a plain message. */
async function refusal(response: Response): Promise<{ code?: string; message?: string }> {
  expect(response.status).toBe(403);
  return (await response.json()) as { code?: string; message?: string };
}

describe("an email is confirmed by a code typed while signed in as that account", () => {
  it("a password sign-up gets no confirm link", async () => {
    const t = setUp();
    await t.signUp("maria@example.com");
    expect(t.linksSent).toEqual([]);
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: false });
  });

  it("an old confirm link opened signed out goes to sign-in and confirms nothing", async () => {
    const t = setUp();
    await t.signUpWithPhone("maria@example.com");
    const response = await t.open(await t.oldConfirmLink("maria@example.com"));
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/sign-in");
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: false, phoneVerified: true });
  });

  it("an old confirm link opened signed in goes to the profile's code step and confirms nothing", async () => {
    const t = setUp();
    const cookie = await t.signUpWithPhone("maria@example.com");
    const response = await t.open(await t.oldConfirmLink("maria@example.com"), cookie);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/profile/settings?confirm=code");
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: false, phoneVerified: true });
  });

  it("asking for a code signed out, or signed in as someone else, is refused and sends nothing", async () => {
    const t = setUp();
    await t.signUpWithPhone("maria@example.com");
    const someoneElse = await t.signUp("sam@example.com");
    for (const cookie of ["", someoneElse]) {
      const asked = await t.askForConfirmCode("maria@example.com", cookie);
      expect(asked).toEqual({ status: 403, code: undefined });
    }
  });

  it("a code typed signed out is refused before it's checked, and still works signed in", async () => {
    const t = setUp();
    const cookie = await t.signUpWithPhone("maria@example.com");
    const { code } = await t.askForConfirmCode("maria@example.com", cookie);
    expect(code).toMatch(/^\d{6}$/);

    const signedOut = await refusal(await t.typeConfirmCode("maria@example.com", code));
    expect(signedOut).toMatchObject({
      code: "SIGN_IN_TO_CONFIRM_EMAIL",
      message: "Sign in first, then enter the code.",
    });
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: false, phoneVerified: true });

    expect((await t.typeConfirmCode("maria@example.com", code, cookie)).status).toBe(200);
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: true });
  });

  it("a code typed signed in as someone else is refused", async () => {
    const t = setUp();
    const cookie = await t.signUpWithPhone("maria@example.com");
    const { code } = await t.askForConfirmCode("maria@example.com", cookie);
    const someoneElse = await t.signUp("sam@example.com");
    const refused = await refusal(await t.typeConfirmCode("maria@example.com", code, someoneElse));
    expect(refused.code).toBe("SIGN_IN_TO_CONFIRM_EMAIL");
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: false, phoneVerified: true });
  });

  it("a right code keeps the session the person is signed in with", async () => {
    const t = setUp();
    const cookie = await t.signUpWithPhone("maria@example.com");
    const { code } = await t.askForConfirmCode("maria@example.com", cookie);
    const sessions = t.sessionCount();
    const response = await t.typeConfirmCode("maria@example.com", code, cookie);
    expect(response.status).toBe(200);
    expect(t.sessionCount()).toBe(sessions);
    expect(response.headers.getSetCookie().some((c) => c.includes("session_token"))).toBe(false);
  });
});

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

  it("the email-change link opened signed out turns the phone off", async () => {
    const t = setUp();
    const cookie = await t.signUpWithPhone("pat@example.com");
    const link = await t.changeEmail(cookie, "maria@example.com");
    expect((await t.open(link)).status).toBe(302);
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: true, phoneVerified: false });
  });
});

describe("an email confirmed while signed in as the account", () => {
  it("the booking's email code step keeps the phone", async () => {
    const t = setUp();
    const cookie = await t.signUpWithPhone("maria@example.com");
    const { code } = await t.askForConfirmCode("maria@example.com", cookie);
    expect((await t.typeConfirmCode("maria@example.com", code, cookie)).status).toBe(200);
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: true, phoneVerified: true });
  });

  it("the email-change link opened in the same browser keeps the phone", async () => {
    const t = setUp();
    const cookie = await t.signUpWithPhone("pat@example.com");
    const link = await t.changeEmail(cookie, "pat.new@example.com");
    expect(link).toContain("/verify-email?token=");
    expect((await t.open(link, cookie)).status).toBe(302);
    expect(t.row("pat.new@example.com")).toMatchObject({
      emailVerified: true,
      phoneVerified: true,
    });
  });
});

describe("the profile's email change keeps its links", () => {
  it("a confirmed account approves from the old address, then confirms the new one", async () => {
    const t = setUp();
    const cookie = await t.signUpWithPhone("pat@example.com");
    const { code } = await t.askForConfirmCode("pat@example.com", cookie);
    expect((await t.typeConfirmCode("pat@example.com", code, cookie)).status).toBe(200);

    await t.changeEmail(cookie, "pat.new@example.com");
    expect(t.linksSent).toEqual([]);
    const approval = t.approvalsSent.at(-1) ?? "";
    expect(readEmailLinkToken(tokenIn(approval))).toMatchObject({
      email: "pat@example.com",
      updateTo: "pat.new@example.com",
      requestType: "change-email-confirmation",
    });

    // Approved from the old inbox (any browser): the new address gets its link,
    // one the app's sendVerificationEmail sends (it names the new address).
    expect((await t.open(approval)).status).toBe(302);
    const confirm = t.linksSent.at(-1) ?? "";
    expect(isEmailChangeToken(tokenIn(confirm))).toBe(true);
    expect(readEmailLinkToken(tokenIn(confirm))).toMatchObject({
      updateTo: "pat.new@example.com",
      requestType: "change-email-verification",
    });
    expect(t.row("pat@example.com")).toMatchObject({ emailVerified: true });

    expect((await t.open(confirm, cookie)).status).toBe(302);
    expect(t.row("pat@example.com")).toBeUndefined();
    expect(t.row("pat.new@example.com")).toMatchObject({
      emailVerified: true,
      phoneVerified: true,
    });
  });
});
