import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { createEmailVerificationToken } from "better-auth/api";
import { emailOTP } from "better-auth/plugins";
import { describe, expect, it, vi } from "vitest";

// auth.ts builds the app's own config at import; its database is only touched inside hooks.
vi.mock("@/database/client", () => ({ db: {}, pool: {} }));
// Account emails: record what would go out, codes included, instead of sending it.
const sendNow = vi.hoisted(() => vi.fn(async (_message: unknown) => true));
vi.mock("@/features/messaging/send", () => ({ sendNow }));
vi.mock("@vercel/functions", () => ({ waitUntil: (work: Promise<unknown>) => work }));
// The customer link (linkCustomer runs linkCustomerToUser): record whose, touch no database.
const linked = vi.hoisted(() => [] as string[]);
vi.mock("@/shared/lib/use-case", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/use-case")>()),
  runUseCase: async (_useCase: unknown, input: { userId: string }) => {
    linked.push(input.userId);
    return { customerId: "customer-1", linked: true };
  },
}));

// The bot check (Vercel BotID): each test says what it answers.
const bot = vi.hoisted(() => ({ flagged: false }));
vi.mock("./bot-check", () => ({ sentByBot: async () => bot.flagged }));

const { auth: app } = await import("./auth");

const ORIGIN = "http://localhost:3000";
const SECRET = "email-proof-test-secret-email-proof-test";

type Row = { id: string; email: string; emailVerified: boolean; phoneVerified: boolean };
type Sent = {
  template: string;
  to: { address: string };
  data: { code?: string; purpose?: string; newEmail?: string | null; url?: string };
};

/** The app's emailOTP options as auth.ts configures them (codes, the email change, what each email says). */
const appEmailCodes = app.options.plugins.find((p) => p.id === "email-otp") as unknown as {
  options: Parameters<typeof emailOTP>[0];
};

/**
 * The app's own auth rules from auth.ts, run by Better Auth 1.7.7 itself on an
 * in-memory store: its before and after hooks, its email settings (no confirm
 * link, the customer link after a proven email), its disabled paths, its
 * emailOTP options and its phone rule (user.update.before). What the app
 * would email is recorded (sendNow), codes included.
 * - An email is confirmed only by a code typed while signed in as that
 *   account; every email link is refused.
 * - The profile's email change is by codes typed in the account: a confirmed
 *   account's current address first, then the new address.
 * - An email confirmed from outside the account turns phone_verified off in
 *   the same write; one confirmed or changed inside it leaves it.
 */
function setUp() {
  const store: Record<string, Record<string, unknown>[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
    // The per-address code counts (code-limit.ts) live in Better Auth's rate_limit table.
    rateLimit: [],
  };
  sendNow.mockClear();
  linked.length = 0;
  bot.flagged = false;
  const auth = betterAuth({
    baseURL: ORIGIN,
    secret: SECRET,
    database: memoryAdapter(store),
    advanced: { database: { generateId: "uuid" } },
    user: {
      additionalFields: {
        phoneVerified: { type: "boolean", required: false, defaultValue: false, input: false },
      },
    },
    emailAndPassword: { enabled: true, autoSignIn: true },
    // The table for the per-address counts; Better Auth's per-caller limiter
    // stays off, as it is outside production.
    rateLimit: { enabled: false, storage: "database" },
    emailVerification: app.options.emailVerification,
    trustedOrigins: app.options.trustedOrigins,
    disabledPaths: app.options.disabledPaths,
    hooks: app.options.hooks,
    databaseHooks: { user: { update: app.options.databaseHooks.user.update } },
    plugins: [emailOTP(appEmailCodes.options)],
  });

  const post = (path: string, body: unknown, cookie = "", origin = ORIGIN) =>
    auth.handler(
      new Request(`${ORIGIN}/api/auth${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin, cookie },
        body: JSON.stringify(body),
      })
    );
  const cookieFrom = (response: Response) =>
    response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";")[0])
      .join("; ");
  const row = (email: string) => store.user.find((u) => u.email === email) as Row | undefined;
  const sent = () => sendNow.mock.calls.map(([message]) => message as Sent);
  /** The last code emailed to `address` for `purpose`. */
  const codeTo = (address: string, purpose: string) =>
    sent()
      .filter((m) => m.to.address === address && m.data.purpose === purpose)
      .at(-1)?.data.code;

  const t = {
    store,
    row,
    sent,
    codeTo,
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
    /** A password sign-up whose email is then confirmed by code (profile's Verify), phone verified too. */
    async signUpConfirmed(email: string): Promise<string> {
      const cookie = await t.signUpWithPhone(email);
      const { code } = await t.askForConfirmCode(email, cookie);
      expect((await t.typeConfirmCode(email, code, cookie)).status).toBe(200);
      expect(row(email)).toMatchObject({ emailVerified: true, phoneVerified: true });
      return cookie;
    },
    /** Another session for an account that has a password (a second device). */
    async signInWithPassword(email: string): Promise<string> {
      return cookieFrom(await post("/sign-in/email", { email, password: "a-long-password-1" }));
    },
    async signInWithEmailCode(email: string, cookie = ""): Promise<number> {
      await post("/email-otp/send-verification-otp", { email, type: "sign-in" });
      return (await post("/sign-in/email-otp", { email, otp: codeTo(email, "sign-in") }, cookie))
        .status;
    },
    /** Tries to sign in with a code that wasn't sent for signing in. */
    async signInWithCode(email: string, otp: string): Promise<number> {
      return (await post("/sign-in/email-otp", { email, otp })).status;
    },
    async signInWithWrongCode(email: string): Promise<number> {
      await post("/email-otp/send-verification-otp", { email, type: "sign-in" });
      return (await post("/sign-in/email-otp", { email, otp: "000000" })).status;
    },
    /** Asks for an emailed code with this body, as the sign-in page or the profile does. */
    askForCode(body: unknown, cookie = ""): Promise<Response> {
      return post("/email-otp/send-verification-otp", body, cookie);
    },
    /** Asks for an emailed code as the iPhone app does: with its own Origin. */
    askForCodeFromApp(body: unknown): Promise<Response> {
      return post("/email-otp/send-verification-otp", body, "", "kosyachts://");
    },
    /** Asks for a code to confirm `email`; the status, and the code if one went out. */
    async askForConfirmCode(
      email: string,
      cookie = ""
    ): Promise<{ status: number; code?: string }> {
      const before = sent().length;
      const response = await post(
        "/email-otp/send-verification-otp",
        { email, type: "email-verification" },
        cookie
      );
      const code = sent()
        .slice(before)
        .find((m) => m.to.address === email && m.data.purpose === "confirm-email")?.data.code;
      return { status: response.status, code };
    },
    /** Types a code to confirm `email`; the response. */
    typeConfirmCode(email: string, otp: string | undefined, cookie = ""): Promise<Response> {
      return post("/email-otp/verify-email", { email, otp }, cookie);
    },
    /** The profile's "Email me a code" (no code), or "Continue" with the current address's code. */
    async askToChange(
      cookie: string,
      newEmail: string,
      otp?: string
    ): Promise<{ status: number; body: Record<string, unknown> }> {
      const response = await post(
        "/email-otp/request-email-change",
        otp === undefined ? { newEmail } : { newEmail, otp },
        cookie
      );
      return { status: response.status, body: (await response.json()) as Record<string, unknown> };
    },
    /** The profile's "Change email" with the new address's code. */
    changeEmail(cookie: string, newEmail: string, otp: string | undefined): Promise<Response> {
      return post("/email-otp/change-email", { newEmail, otp }, cookie);
    },
    /** The old link-based change (Better Auth's core /change-email). */
    oldChangeRequest(cookie: string, newEmail: string): Promise<Response> {
      return post("/change-email", { newEmail, callbackURL: "/profile/settings" }, cookie);
    },
    async sessionEmail(cookie: string): Promise<string | null> {
      const response = await auth.handler(
        new Request(`${ORIGIN}/api/auth/get-session`, { headers: { origin: ORIGIN, cookie } })
      );
      const body = (await response.json()) as { user?: { email?: string } } | null;
      return body?.user?.email ?? null;
    },
    open(link: string, cookie = ""): Promise<Response> {
      return auth.handler(new Request(link, { headers: { origin: ORIGIN, cookie } }));
    },
    /** A plain "Confirm my email" link as Better Auth made them before AUTH-2. */
    async oldConfirmLink(email: string): Promise<string> {
      const token = await createEmailVerificationToken(SECRET, email);
      return `${ORIGIN}/api/auth/verify-email?token=${token}&callbackURL=${encodeURIComponent("/")}`;
    },
    /** One of the old email change's links: the approval to the old address, or the confirm to the new one. */
    async oldChangeLink(
      email: string,
      newEmail: string,
      requestType: "change-email-confirmation" | "change-email-verification"
    ): Promise<string> {
      const token = await createEmailVerificationToken(SECRET, email, newEmail, 3600, {
        requestType,
      });
      return `${ORIGIN}/api/auth/verify-email?token=${token}&callbackURL=${encodeURIComponent("/profile/settings?verified=1")}`;
    },
  };
  return t;
}

/** The refusal's body: a stable code and a plain message. */
async function refusal(response: Response): Promise<{ code?: string; message?: string }> {
  expect(response.status).toBe(403);
  return (await response.json()) as { code?: string; message?: string };
}

/** The error code of a Better Auth answer. */
async function codeOf(response: Response): Promise<string | undefined> {
  return ((await response.json()) as { code?: string }).code;
}

describe("an email is confirmed by a code typed while signed in as that account", () => {
  it("a password sign-up gets no confirm link", async () => {
    const t = setUp();
    await t.signUp("maria@example.com");
    expect(t.sent()).toEqual([]);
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

  it("a right code keeps the session the person is signed in with, and links the customer", async () => {
    const t = setUp();
    const cookie = await t.signUpWithPhone("maria@example.com");
    const { code } = await t.askForConfirmCode("maria@example.com", cookie);
    const sessions = t.sessionCount();
    const response = await t.typeConfirmCode("maria@example.com", code, cookie);
    expect(response.status).toBe(200);
    expect(t.sessionCount()).toBe(sessions);
    expect(response.headers.getSetCookie().some((c) => c.includes("session_token"))).toBe(false);
    expect(linked).toContain(t.row("maria@example.com")!.id);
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
});

describe("the booking's email code step", () => {
  it("keeps the phone: it's typed signed in as the account", async () => {
    const t = setUp();
    const cookie = await t.signUpWithPhone("maria@example.com");
    const { code } = await t.askForConfirmCode("maria@example.com", cookie);
    expect((await t.typeConfirmCode("maria@example.com", code, cookie)).status).toBe(200);
    expect(t.row("maria@example.com")).toMatchObject({ emailVerified: true, phoneVerified: true });
  });
});

describe("the profile's email change is by codes typed in the account", () => {
  it("an unconfirmed account goes straight to the new address's code", async () => {
    const t = setUp();
    const cookie = await t.signUpWithPhone("pat@example.com");
    const { id } = t.row("pat@example.com")!;

    const asked = await t.askToChange(cookie, "pat.new@example.com");
    expect(asked).toEqual({ status: 200, body: { success: true } });
    // Nothing to the current (unconfirmed, maybe mistyped) address; one code to the new one.
    expect(t.sent().map((m) => [m.to.address, m.data.purpose])).toEqual([
      ["pat.new@example.com", "change-email"],
    ]);

    linked.length = 0;
    const code = t.codeTo("pat.new@example.com", "change-email");
    const changed = await t.changeEmail(cookie, "pat.new@example.com", code);
    expect(changed.status).toBe(200);
    expect(t.row("pat@example.com")).toBeUndefined();
    // Confirmed by the code; the phone stays (this is inside the account).
    expect(t.row("pat.new@example.com")).toMatchObject({
      id,
      emailVerified: true,
      phoneVerified: true,
    });
    // The customer with the new address links to the account, as a confirmed email does.
    expect(linked).toContain(id);
    // The session it was typed in carries on, now with the new address.
    expect(await t.sessionEmail(cookie)).toBe("pat.new@example.com");
  });

  it("a confirmed account gives a code from its current address first, and can't skip it", async () => {
    const t = setUp();
    const cookie = await t.signUpConfirmed("pat@example.com");
    const { id } = t.row("pat@example.com")!;
    sendNow.mockClear();

    const asked = await t.askToChange(cookie, "pat.new@example.com");
    expect(asked).toEqual({ status: 200, body: { success: true, currentEmailCodeSent: true } });
    // The current address gets a code naming the new one; the new address gets nothing yet.
    expect(t.sent()).toHaveLength(1);
    expect(t.sent()[0]).toMatchObject({
      template: "auth.sign_in_code",
      to: { address: "pat@example.com" },
      data: { purpose: "approve-email-change", newEmail: "pat.new@example.com" },
    });
    const approval = t.codeTo("pat@example.com", "approve-email-change");
    expect(approval).toMatch(/^\d{6}$/);

    // No skipping: no new-address code exists, a guess at one is refused,
    // and asking again only sends the current address another code.
    const skipped = await t.changeEmail(cookie, "pat.new@example.com", "123456");
    expect(skipped.status).toBe(400);
    expect(await codeOf(skipped)).toBe("INVALID_OTP");
    expect((await t.askToChange(cookie, "pat.new@example.com")).body).toEqual({
      success: true,
      currentEmailCodeSent: true,
    });
    const wrong = await t.askToChange(cookie, "pat.new@example.com", "000000");
    expect(wrong.status).toBe(400);
    expect(wrong.body.code).toBe("INVALID_OTP");
    expect(t.codeTo("pat.new@example.com", "change-email")).toBeUndefined();

    // The newest current-address code approves it; then the new address gets its code.
    const latest = t.codeTo("pat@example.com", "approve-email-change")!;
    expect(await t.askToChange(cookie, "pat.new@example.com", latest)).toEqual({
      status: 200,
      body: { success: true },
    });
    const code = t.codeTo("pat.new@example.com", "change-email");
    expect(code).toMatch(/^\d{6}$/);

    linked.length = 0;
    expect((await t.changeEmail(cookie, "pat.new@example.com", code)).status).toBe(200);
    expect(t.row("pat.new@example.com")).toMatchObject({
      id,
      emailVerified: true,
      phoneVerified: true,
    });
    expect(linked).toContain(id);
    expect(await t.sessionEmail(cookie)).toBe("pat.new@example.com");
  });

  it("an approval code is single use, approves only the address it names, and only this session", async () => {
    const t = setUp();
    const cookie = await t.signUpConfirmed("pat@example.com");
    await t.askToChange(cookie, "pat.new@example.com");
    const approval = t.codeTo("pat@example.com", "approve-email-change")!;

    // Not for another address.
    const elsewhere = await t.askToChange(cookie, "someone.else@example.com", approval);
    expect(elsewhere.status).toBe(400);
    expect(t.codeTo("someone.else@example.com", "change-email")).toBeUndefined();

    expect((await t.askToChange(cookie, "pat.new@example.com", approval)).status).toBe(200);
    // Spent: it doesn't work twice.
    const again = await t.askToChange(cookie, "pat.new@example.com", approval);
    expect(again.status).toBe(400);
    expect(again.body.code).toBe("INVALID_OTP");

    // "Send a new code" in this session goes straight to the new address...
    sendNow.mockClear();
    expect((await t.askToChange(cookie, "pat.new@example.com")).body).toEqual({ success: true });
    expect(t.sent().map((m) => [m.to.address, m.data.purpose])).toEqual([
      ["pat.new@example.com", "change-email"],
    ]);
    // ...but another session of the same account still has to approve.
    const otherDevice = await t.signInWithPassword("pat@example.com");
    expect((await t.askToChange(otherDevice, "pat.new@example.com")).body).toEqual({
      success: true,
      currentEmailCodeSent: true,
    });
  });

  it("a session's approval is for that change only: once the email moves, the new address approves", async () => {
    const t = setUp();
    const laptop = await t.signUpConfirmed("pat@example.com");
    const phone = await t.signInWithPassword("pat@example.com");

    // The laptop approves pat -> x from pat's inbox, and stops there.
    await t.askToChange(laptop, "x@example.com");
    const fromPat = t.codeTo("pat@example.com", "approve-email-change")!;
    expect((await t.askToChange(laptop, "x@example.com", fromPat)).status).toBe(200);

    // The phone moves the account to y, approved from pat and confirmed by y's code.
    await t.askToChange(phone, "y@example.com");
    const alsoFromPat = t.codeTo("pat@example.com", "approve-email-change")!;
    expect((await t.askToChange(phone, "y@example.com", alsoFromPat)).status).toBe(200);
    const fromY = t.codeTo("y@example.com", "change-email")!;
    expect((await t.changeEmail(phone, "y@example.com", fromY)).status).toBe(200);

    // The laptop's old approval (pat -> x) doesn't carry over to y -> x: y approves first.
    sendNow.mockClear();
    expect((await t.askToChange(laptop, "x@example.com")).body).toEqual({
      success: true,
      currentEmailCodeSent: true,
    });
    expect(t.sent().map((m) => [m.to.address, m.data.purpose])).toEqual([
      ["y@example.com", "approve-email-change"],
    ]);
    expect(t.codeTo("x@example.com", "change-email")).toBeUndefined();
    expect(t.row("y@example.com")).toMatchObject({ emailVerified: true });
  });

  it("an approval code allows 5 tries and lasts 10 minutes", async () => {
    const t = setUp();
    const cookie = await t.signUpConfirmed("pat@example.com");
    await t.askToChange(cookie, "pat.new@example.com");
    const approval = t.codeTo("pat@example.com", "approve-email-change")!;
    const wrongCode = approval === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i += 1) {
      expect((await t.askToChange(cookie, "pat.new@example.com", wrongCode)).body.code).toBe(
        "INVALID_OTP"
      );
    }
    const spent = await t.askToChange(cookie, "pat.new@example.com", approval);
    expect(spent).toMatchObject({ status: 403, body: { code: "TOO_MANY_ATTEMPTS" } });

    await t.askToChange(cookie, "pat.new@example.com");
    const fresh = t.codeTo("pat@example.com", "approve-email-change")!;
    for (const row of t.store.verification) {
      if (String(row.identifier).startsWith("approve-email-change-otp-")) {
        row.expiresAt = new Date(Date.now() - 1000);
      }
    }
    const late = await t.askToChange(cookie, "pat.new@example.com", fresh);
    expect(late).toMatchObject({ status: 400, body: { code: "OTP_EXPIRED" } });
    expect(t.codeTo("pat.new@example.com", "change-email")).toBeUndefined();
  });

  it("the new address's code works only typed in the account that asked", async () => {
    const t = setUp();
    // Someone signs up with their own address and a password (unconfirmed, so no
    // approval step), then asks to change the email to a stranger's.
    const theirs = await t.signUp("sam@example.com");
    expect((await t.askToChange(theirs, "maria@example.com")).status).toBe(200);
    const code = t.codeTo("maria@example.com", "change-email")!;
    expect(code).toMatch(/^\d{6}$/);

    // The stranger's email has a code, never a link that does anything by itself.
    for (const message of t.sent()) {
      expect(message.template).toBe("auth.sign_in_code");
      expect(message.data).not.toHaveProperty("url");
    }

    // Whatever the stranger does with it outside that account changes nothing:
    // it isn't a link, it doesn't sign in, it doesn't confirm anything.
    expect((await t.changeEmail("", "maria@example.com", code)).status).toBe(401);
    expect(await t.signInWithCode("maria@example.com", code)).toBe(400);
    expect((await t.typeConfirmCode("maria@example.com", code)).status).toBe(403);
    // Nor typed into another account.
    const another = await t.signUp("lee@example.com");
    const elsewhere = await t.changeEmail(another, "maria@example.com", code);
    expect(elsewhere.status).toBe(400);
    expect(await codeOf(elsewhere)).toBe("INVALID_OTP");

    // No account took the stranger's address, and none was made for it. (Only
    // typing this code into sam's own signed-in profile would change it: the
    // stranger would have to hand it over, which the email warns against.)
    expect(t.row("maria@example.com")).toBeUndefined();
    expect(t.row("sam@example.com")).toMatchObject({ emailVerified: false });
    expect(t.row("lee@example.com")).toMatchObject({ emailVerified: false });
  });

  it("an address that already has an account gets nothing, and the answer is the same", async () => {
    const t = setUp();
    await t.signUp("maria@example.com");
    const theirs = await t.signUp("sam@example.com");
    sendNow.mockClear();

    const taken = await t.askToChange(theirs, "maria@example.com");
    const free = await t.askToChange(theirs, "nobody@example.com");
    expect(taken).toEqual(free);
    expect(t.sent().map((m) => m.to.address)).toEqual(["nobody@example.com"]);
    const guessed = await t.changeEmail(theirs, "maria@example.com", "123456");
    expect(guessed.status).toBe(400);
    expect(t.row("sam@example.com")).toBeDefined();
  });

  it("asking signed out is refused and sends nothing", async () => {
    const t = setUp();
    expect((await t.askToChange("", "pat.new@example.com")).status).toBe(401);
    expect((await t.changeEmail("", "pat.new@example.com", "123456")).status).toBe(401);
    expect(t.sent()).toEqual([]);
  });

  it("the old link-based change is off, and its old links change nothing", async () => {
    const t = setUp();
    const cookie = await t.signUpConfirmed("pat@example.com");
    sendNow.mockClear();

    expect((await t.oldChangeRequest(cookie, "pat.new@example.com")).status).toBe(404);
    expect(t.sent()).toEqual([]);

    for (const requestType of ["change-email-confirmation", "change-email-verification"] as const) {
      const link = await t.oldChangeLink("pat@example.com", "pat.new@example.com", requestType);
      const signedIn = await t.open(link, cookie);
      expect(signedIn.status).toBe(302);
      expect(signedIn.headers.get("location")).toBe("/profile/settings?confirm=code");
      const signedOut = await t.open(link);
      expect(signedOut.status).toBe(302);
      expect(signedOut.headers.get("location")).toBe("/sign-in");
      expect(signedOut.headers.getSetCookie()).toEqual([]);
    }
    expect(t.row("pat.new@example.com")).toBeUndefined();
    expect(t.row("pat@example.com")).toMatchObject({ emailVerified: true, phoneVerified: true });
    expect(t.sent()).toEqual([]);
  });
});

describe("who may ask for an emailed code", () => {
  const signInCode = (email: unknown) => ({ email, type: "sign-in" });

  it("a program, not a browser on our pages, is refused: 403 NOT_A_BROWSER, nothing sent or counted", async () => {
    const t = setUp();
    bot.flagged = true;
    const refused = await t.askForCode(signInCode("maria@example.com"));
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: "NOT_A_BROWSER" });
    expect(t.sent()).toEqual([]);
    expect(t.store.rateLimit).toEqual([]);

    bot.flagged = false;
    expect((await t.askForCode(signInCode("maria@example.com"))).status).toBe(200);
    expect(t.codeTo("maria@example.com", "sign-in")).toMatch(/^\d{6}$/);
  });

  it("a confirm-email code is refused the same way", async () => {
    const t = setUp();
    const cookie = await t.signUp("pat@example.com");
    bot.flagged = true;
    expect(await t.askForConfirmCode("pat@example.com", cookie)).toEqual({ status: 403 });
  });

  it("the iPhone app, which carries no proof, is sent a code only for an address with a login", async () => {
    const t = setUp();
    await t.signUp("pat@example.com");
    // The app is never asked for the browser's proof.
    bot.flagged = true;

    const known = await t.askForCodeFromApp(signInCode("Pat@Example.com"));
    expect(known.status).toBe(200);
    expect(await known.json()).toEqual({ success: true });
    expect(t.codeTo("pat@example.com", "sign-in")).toMatch(/^\d{6}$/);
    sendNow.mockClear();

    // A stranger's address: the same answer, no email, nothing counted against it.
    const stranger = await t.askForCodeFromApp(signInCode("stranger@example.com"));
    expect(stranger.status).toBe(200);
    expect(await stranger.json()).toEqual({ success: true });
    expect(t.sent()).toEqual([]);
    expect(t.store.rateLimit).toHaveLength(1);
    expect(t.row("stranger@example.com")).toBeUndefined();
  });

  it("the app's door leaves what isn't an address to Better Auth's own answer", async () => {
    const t = setUp();
    expect((await t.askForCodeFromApp(signInCode("not an address"))).status).toBe(400);
    expect(t.sent()).toEqual([]);
  });
});

describe("emailed codes are limited per address", () => {
  const signInCode = (email: unknown) => ({ email, type: "sign-in" });

  it("3 codes per address in 10 minutes; the 4th is Better Auth's own 429 and sends nothing", async () => {
    const t = setUp();
    for (let i = 0; i < 3; i += 1) {
      expect((await t.askForCode(signInCode("maria@example.com"))).status).toBe(200);
    }
    expect(t.sent()).toHaveLength(3);
    sendNow.mockClear();

    const refused = await t.askForCode(signInCode("maria@example.com"));
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ message: "Too many requests. Please try again later." });
    const retryAfter = Number(refused.headers.get("x-retry-after"));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(600);
    expect(t.sent()).toEqual([]);
  });

  it("counts an address however it's written, and stores only its hash", async () => {
    const t = setUp();
    for (const email of ["maria@example.com", "Maria@Example.com", "MARIA@EXAMPLE.COM"]) {
      expect((await t.askForCode(signInCode(email))).status).toBe(200);
    }
    expect((await t.askForCode(signInCode("  maria@example.com "))).status).toBe(429);
    expect(t.store.rateLimit).toHaveLength(1);
    expect(t.store.rateLimit[0]).toMatchObject({ count: 3 });
    expect(String(t.store.rateLimit[0].key)).toMatch(/^code-send:email:[\w-]{43}$/);
  });

  it("each address has its own count", async () => {
    const t = setUp();
    for (let i = 0; i < 3; i += 1) await t.askForCode(signInCode("maria@example.com"));
    expect((await t.askForCode(signInCode("maria@example.com"))).status).toBe(429);
    expect((await t.askForCode(signInCode("sam@example.com"))).status).toBe(200);
    expect(t.codeTo("sam@example.com", "sign-in")).toMatch(/^\d{6}$/);
  });

  it("confirm-email codes count toward the same address, before the confirm check answers", async () => {
    const t = setUp();
    const cookie = await t.signUpWithPhone("maria@example.com");
    expect((await t.askForCode(signInCode("maria@example.com"))).status).toBe(200);
    expect((await t.askForCode(signInCode("maria@example.com"))).status).toBe(200);
    expect((await t.askForConfirmCode("maria@example.com", cookie)).status).toBe(200);
    sendNow.mockClear();

    expect(await t.askForConfirmCode("maria@example.com", cookie)).toEqual({ status: 429 });
    expect((await t.askForCode(signInCode("maria@example.com"))).status).toBe(429);
    expect(t.sent()).toEqual([]);
  });

  it("a confirm-email code asked for signed out, or as someone else, is refused and not counted", async () => {
    const t = setUp();
    await t.signUpWithPhone("maria@example.com");
    const someoneElse = await t.signUp("sam@example.com");
    for (let i = 0; i < 3; i += 1) {
      for (const cookie of ["", someoneElse]) {
        const asked = await t.askForConfirmCode("maria@example.com", cookie);
        expect(asked).toEqual({ status: 403, code: undefined });
      }
    }
    // Those sent nothing, so Maria still has all 3 of her codes.
    for (let i = 0; i < 3; i += 1) {
      expect((await t.askForCode(signInCode("maria@example.com"))).status).toBe(200);
    }
    expect((await t.askForCode(signInCode("maria@example.com"))).status).toBe(429);
  });

  it("junk is refused before it's counted, and a kind that sends nothing isn't counted", async () => {
    const t = setUp();
    for (const body of [
      signInCode("not-an-email"),
      signInCode(42),
      signInCode(`${"x".repeat(5000)}@`),
      { type: "sign-in" },
      { email: "maria@example.com", type: "nonsense" },
      { email: "maria@example.com" },
    ]) {
      expect((await t.askForCode(body)).status).toBe(400);
    }
    expect(
      (await t.askForCode({ email: "maria@example.com", type: "forget-password" })).status
    ).toBe(200);
    expect(t.store.rateLimit).toEqual([]);
    expect(t.sent()).toEqual([]);

    for (let i = 0; i < 3; i += 1) {
      expect((await t.askForCode(signInCode("maria@example.com"))).status).toBe(200);
    }
  });

  it("an address gets codes again once its 10 minutes are up", async () => {
    const t = setUp();
    for (let i = 0; i < 3; i += 1) await t.askForCode(signInCode("maria@example.com"));
    expect((await t.askForCode(signInCode("maria@example.com"))).status).toBe(429);

    const [row] = t.store.rateLimit;
    row.lastRequest = Number(row.lastRequest) - 10 * 60_000;
    expect((await t.askForCode(signInCode("maria@example.com"))).status).toBe(200);
    expect(t.store.rateLimit[0]).toMatchObject({ count: 1 });
  });
});
