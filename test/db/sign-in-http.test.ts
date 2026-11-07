import { randomInt } from "node:crypto";
import { hash } from "bcryptjs";
import { and, eq, inArray, like, or } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import {
  accounts,
  authVerifications,
  captainProfiles,
  messages,
  ownerAccountMembers,
  rateLimits,
  sessions,
  users,
} from "@/database/schema";
import { DEACTIVATED_MESSAGE } from "@/features/auth/deactivated";
import { inTransaction } from "@/shared/lib/use-case";
import { makeOwner, newPhone, outside, unique } from "./setup";

/**
 * Signing in end to end, the way the browser does it. Every auth request goes to
 * the app's own /api/auth route (app/api/auth/[...all]/route.ts) with the
 * site's Origin, the browser's cookies and its own caller address, so Better
 * Auth's origin check, per-caller limits, the app's hooks and the admin
 * plugin's deactivated check all run. The cookie each answer sets is kept,
 * and the next page the browser opens (/after-sign-in, the reset page) is
 * rendered with it. Texted codes go through the server actions the text
 * sign-in calls; only Twilio's "that code is right" stands in.
 * - Each role, signing in by password, lands in its area; a booking's way
 *   back wins.
 * - A deactivated login gets the one message by password, by email code and
 *   by text code, and no session; the forms show that message.
 * - A team login with a password and an unconfirmed email, signing in by
 *   code, lands in its area and loses the password.
 * - A set-up link, from the email to the page to a password to the area;
 *   also when its owner signed in by code first (the page isn't bounced).
 *   Someone else signed in in that browser is told who it signs them in as.
 * - Forgot password answers the same for every address and sends a
 *   deactivated login nothing; a text-code guest is asked to choose a
 *   password, never told they were added, even once the profile changed
 *   their phone and they signed out.
 * - Every way in records the login's first sign-in: a password, a password
 *   sign-up, an email code (sign-up too), a text code (sign-up too), and a
 *   set-up link's password. A deactivated try records nothing. Later
 *   sign-ins leave that date, and the login's updated_at, as they were.
 * - The 4th email code to one address in 10 minutes is refused; another
 *   address from the same caller still gets one.
 */

const browser = vi.hoisted(() => ({
  /** The browser's cookies, decoded, as next/headers' cookies() hands them to the pages. */
  cookies: new Map<string, string>(),
  /** The caller address of the request in flight. */
  ip: "",
  /** The account emails' sends (waitUntil), awaited before the outbox is read. */
  sending: [] as Promise<unknown>[],
}));

vi.mock("@vercel/functions", () => ({
  waitUntil: (work: Promise<unknown>) => {
    browser.sending.push(work);
  },
}));
// getSession is read once per request in Next; here every page is a new request.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": browser.ip }),
  cookies: async () => ({
    get: (name: string) => {
      const value = browser.cookies.get(name);
      return value === undefined ? undefined : { name, value };
    },
    getAll: () => [...browser.cookies].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, o?: { maxAge?: number }) => {
      if (value === "" || o?.maxAge === 0) browser.cookies.delete(name);
      else browser.cookies.set(name, value);
    },
    delete: (name: string) => browser.cookies.delete(name),
  }),
}));
// The browser's side: only what the pages hand it, and its error maps, are read here.
vi.mock("@/features/auth/components/ResetPasswordForm", () => ({ default: () => null }));
vi.mock("@/features/auth/components/AuthFrame", () => ({
  AuthFrame: ({ children }: { children: unknown }) => children,
}));
vi.mock("@/shared/lib/auth/auth-client", () => ({ authClient: {} }));

const { GET, POST } = await import("@/app/api/auth/[...all]/route");
const { auth } = await import("@/shared/lib/auth/auth");
const { default: AfterSignInPage } = await import("@/app/after-sign-in/page");
const { default: AuthLayout } = await import("@/app/(auth)/layout");
const { default: PasswordLinkLayout } = await import("@/app/(password-link)/layout");
const { default: ResetPasswordPage } = await import("@/app/(password-link)/reset-password/page");
const { afterSignInHref } = await import("@/features/auth/client/safe-redirect");
const { authErrorMessage } = await import("@/features/auth/client/email-auth");
const { codeErrorMessage } = await import("@/features/auth/client/email-code");
const { signInHref } = await import("@/features/auth/sign-in-redirect");
const { completeBookingPhoneProfile, verifyBookingPhoneCode } = await import(
  "@/features/auth/actions/booking-phone-auth"
);
const { codeSendKey } = await import("@/shared/lib/auth/code-limit");
const twilio = await import("@/shared/lib/services/twilio.service");
const { userService } = await import("@/features/users/user.service");

const ORIGIN = auth.options.baseURL;
const PASSWORD = "Harbour-Lights-2026!";
let passwordHash = "";

/** Every caller address and counted address used here, for the clean-up. */
const callers: string[] = [];
const countKeys: string[] = [];

beforeAll(async () => {
  passwordHash = await hash(PASSWORD, 4);
});

beforeEach(() => {
  browser.cookies.clear();
});

afterAll(async () => {
  const mine = callers.map((ip) => like(rateLimits.key, `${ip}|%`));
  if (mine.length) await db.delete(rateLimits).where(or(...mine));
  if (countKeys.length) await db.delete(rateLimits).where(inArray(rateLimits.key, countKeys));
});

/** A caller address of its own, so Better Auth's per-caller limits never meet another test's. */
function newCaller(): string {
  const ip = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
  callers.push(ip);
  return ip;
}

/** Keeps the cookies an answer sets, as the browser would. */
function keepCookies(headers: Headers) {
  for (const line of headers.getSetCookie()) {
    const [pair] = line.split(";");
    const at = pair.indexOf("=");
    const name = pair.slice(0, at);
    const value = decodeURIComponent(pair.slice(at + 1));
    if (value === "" || /max-age=0/i.test(line)) browser.cookies.delete(name);
    else browser.cookies.set(name, value);
  }
}

/**
 * The browser's request to /api/auth/<path>: a POST with `body`, else a GET.
 * The site's Origin, the browser's cookies, and a new caller unless `ip`.
 */
async function call(path: string, body?: unknown, o: { ip?: string } = {}): Promise<Response> {
  browser.ip = o.ip ?? newCaller();
  const headers = new Headers({ origin: ORIGIN, "x-forwarded-for": browser.ip });
  const cookie = [...browser.cookies]
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join("; ");
  if (cookie) headers.set("cookie", cookie);
  const url = new URL(`/api/auth${path}`, ORIGIN);
  let response: Response;
  if (body === undefined) {
    response = await GET(new Request(url, { headers }));
  } else {
    headers.set("content-type", "application/json");
    response = await POST(
      new Request(url, { method: "POST", headers, body: JSON.stringify(body) })
    );
  }
  keepCookies(response.headers);
  return response;
}

/** An answer's status and JSON body, as the browser's auth client reads them. */
async function answer(response: Response): Promise<{
  status: number;
  code?: string;
  message?: string;
}> {
  const body = (await response.json().catch(() => ({}))) as { code?: string; message?: string };
  return { status: response.status, code: body.code, message: body.message };
}

/**
 * The page the browser opens next, `href` (the sign-in forms push
 * afterSignInHref): /after-sign-in renders with the browser's session and
 * its query as Next hands it over. Where it sends them.
 */
async function open(href: string): Promise<string> {
  const url = new URL(href, ORIGIN);
  expect(url.pathname).toBe("/after-sign-in");
  const asked = url.searchParams.getAll("callbackUrl");
  const callbackUrl = asked.length > 1 ? asked : asked[0];
  const error = await AfterSignInPage({ searchParams: Promise.resolve({ callbackUrl }) }).then(
    () => null,
    (e: unknown) => e
  );
  const match = error instanceof Error ? /^REDIRECT (.+)$/.exec(error.message) : null;
  if (!match) throw new Error(`/after-sign-in didn't redirect: ${String(error)}`);
  return match[1];
}

/** Every account email sent so far, once its sends have finished. */
async function sent() {
  await Promise.all(browser.sending.splice(0));
  return outside.emails;
}

/** The password emails written for this address (the message rows keep the real recipient). */
async function passwordEmailsTo(email: string) {
  await sent();
  return db
    .select({ subject: messages.subject })
    .from(messages)
    .where(and(eq(messages.toAddress, email), eq(messages.template, "auth.reset_password")));
}

const sessionsOf = (userId: string) =>
  db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId));

/** When this login first signed in, as recorded on it (null: never). */
async function firstSignedInAt(userId: string): Promise<Date | null> {
  const [row] = await db
    .select({ at: users.firstSignedInAt })
    .from(users)
    .where(eq(users.id, userId));
  return row.at;
}

/** The login with this address: its id and first sign-in. */
async function loginByEmail(email: string): Promise<{ id: string; at: Date | null }> {
  const [row] = await db
    .select({ id: users.id, at: users.firstSignedInAt })
    .from(users)
    .where(eq(users.email, email));
  return row;
}

/** Runs `work` with Better Auth's breached-password check (Have I Been Pwned) answering clean. */
async function withCleanPasswordCheck<T>(work: () => Promise<T>): Promise<T> {
  const offline = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: unknown) =>
    String(input).startsWith("https://api.pwnedpasswords.com/")
      ? new Response("", { status: 200 })
      : offline(input as RequestInfo)
  );
  try {
    return await work();
  } finally {
    vi.stubGlobal("fetch", offline);
  }
}

/**
 * A login with `role` (Better Auth's comma list): a password unless
 * `password: false`, email confirmed unless `emailVerified: false`, and a
 * confirmed phone when `phone` is given.
 */
async function login(
  role: string,
  o: { password?: boolean; emailVerified?: boolean; banned?: boolean; phone?: string } = {}
): Promise<{ userId: string; email: string }> {
  const name = unique("http");
  const email = `${name}@kos.test`;
  const userId = await inTransaction(async (tx) => {
    const [row] = await tx
      .insert(users)
      .values({
        email,
        name: `Http ${name}`,
        firstName: "Http",
        role,
        emailVerified: o.emailVerified ?? true,
        banned: o.banned ?? false,
        phoneNumber: o.phone ?? null,
        phoneVerified: o.phone !== undefined,
      })
      .returning({ id: users.id });
    if (o.password !== false) {
      await tx.insert(accounts).values({
        userId: row.id,
        providerId: "credential",
        accountId: row.id,
        password: passwordHash,
      });
    }
    return row.id;
  });
  return { userId, email };
}

/** A password sign-in from the sign-in form (no callbackURL: the form moves on itself). */
function signInWithPassword(email: string, password = PASSWORD) {
  browser.cookies.clear();
  return call("/sign-in/email", { email, password });
}

/** Asks for a sign-in code by email. */
function askForCode(email: string, ip?: string) {
  countKeys.push(codeSendKey("email", email));
  return call("/email-otp/send-verification-otp", { email, type: "sign-in" }, { ip });
}

/** Asks for a code, reads it from the one email it sent, types it. */
async function signInWithCode(email: string): Promise<Response> {
  browser.cookies.clear();
  outside.emails.length = 0;
  expect((await askForCode(email)).status).toBe(200);
  const [mail, ...more] = await sent();
  expect(more).toEqual([]);
  const code = mail.text.match(/\n\n(\d{6})\n\n/)?.[1];
  if (!code) throw new Error("no code in the email");
  return call("/sign-in/email-otp", { email, otp: code });
}

/** Twilio's check of a texted code answers yes (nothing is texted or checked for real). */
function twilioSaysTheCodeIsRight() {
  return vi.spyOn(twilio, "checkVerification").mockResolvedValue({ success: true });
}

describe("a password, over HTTP", () => {
  it("lands each role in its area", async () => {
    const { ownerAccountId } = await makeOwner();
    const cases: { role: string; member?: "OWNER" | "MANAGER"; captain?: true; area: string }[] = [
      { role: "admin,superadmin", area: "/admin" },
      { role: "admin", area: "/admin" },
      { role: "broker", area: "/brokers" },
      { role: "customer", member: "OWNER", area: "/owner" },
      { role: "customer", member: "MANAGER", area: "/owner" },
      { role: "captain", captain: true, area: "/profile/captain" },
      { role: "crew", area: "/profile/crew" },
      { role: "customer", area: "/profile" },
    ];
    for (const c of cases) {
      const person = await login(c.role);
      if (c.member) {
        await inTransaction((tx) =>
          tx
            .insert(ownerAccountMembers)
            .values({ ownerAccountId, userId: person.userId, role: c.member! })
        );
      }
      if (c.captain) {
        await inTransaction((tx) => tx.insert(captainProfiles).values({ userId: person.userId }));
      }
      expect(await firstSignedInAt(person.userId)).toBeNull();
      const signedIn = await signInWithPassword(person.email);
      expect(signedIn.status, c.role).toBe(200);
      expect(await firstSignedInAt(person.userId), c.role).not.toBeNull();
      // The form gets no address to go to; it moves on to /after-sign-in itself.
      expect(await signedIn.json()).toMatchObject({ redirect: false });
      expect(await open(afterSignInHref()), `${c.role} ${c.member ?? ""}`).toBe(c.area);
    }
  });

  it("a later sign-in, any way in, leaves the first one's date and the login's updated_at as they were", async () => {
    const person = await login("customer");
    const marks = async () => {
      const [row] = await db
        .select({ at: users.firstSignedInAt, updatedAt: users.updatedAt })
        .from(users)
        .where(eq(users.id, person.userId));
      return row;
    };
    const made = await marks();
    expect(made.at).toBeNull();

    expect((await signInWithPassword(person.email)).status).toBe(200);
    const first = await marks();
    expect(first.at).not.toBeNull();
    // People's Last activity reads updated_at; recording the sign-in doesn't move it.
    expect(first.updatedAt).toEqual(made.updatedAt);

    expect((await signInWithPassword(person.email)).status).toBe(200);
    expect((await signInWithCode(person.email)).status).toBe(200);
    expect(await sessionsOf(person.userId)).toHaveLength(3);
    expect(await marks()).toEqual(first);
  });

  it("a booking's way back wins over the area, query and all", async () => {
    const admin = await login("admin");
    const booking =
      "/bookings/3f0c/details?start=2026-12-05T14:00:00.000Z&end=2026-12-05T18:00:00.000Z&guests=6";
    // The booking page sends them to sign in with it; the sign-in page passes it on.
    const callbackUrl = new URL(signInHref(booking), ORIGIN).searchParams.get("callbackUrl");
    expect((await signInWithPassword(admin.email)).status).toBe(200);
    expect(await open(afterSignInHref(callbackUrl))).toBe(booking);
  });

  it("a deactivated login: BANNED_USER with the one message, the form shows it, and no session", async () => {
    const person = await login("broker", { banned: true });
    const refused = await answer(await signInWithPassword(person.email));
    expect(refused).toEqual({ status: 403, code: "BANNED_USER", message: DEACTIVATED_MESSAGE });
    expect(authErrorMessage(refused, "Couldn't sign you in.")).toBe(DEACTIVATED_MESSAGE);
    expect(browser.cookies.size).toBe(0);
    expect(await sessionsOf(person.userId)).toEqual([]);
    expect(await firstSignedInAt(person.userId)).toBeNull();
  });

  it("a password sign-up signs them straight in, and records it", async () => {
    const email = `${unique("signup")}@kos.test`;
    const signedUp = await withCleanPasswordCheck(() =>
      call("/sign-up/email", {
        email,
        password: PASSWORD,
        name: "Sam Lee",
        firstName: "Sam",
        lastName: "Lee",
      })
    );
    expect(signedUp.status).toBe(200);
    const made = await loginByEmail(email);
    expect(await sessionsOf(made.id)).toHaveLength(1);
    expect(made.at).not.toBeNull();
  });
});

describe("a code by email, over HTTP", () => {
  it("a team login with a password and an unconfirmed email lands in its area, and the password is gone", async () => {
    const admin = await login("admin", { emailVerified: false });
    expect(await firstSignedInAt(admin.userId)).toBeNull();
    expect((await signInWithCode(admin.email)).status).toBe(200);
    expect(await firstSignedInAt(admin.userId)).not.toBeNull();
    expect(await open(afterSignInHref())).toBe("/admin");
    const credential = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.userId, admin.userId), eq(accounts.providerId, "credential")));
    expect(credential).toEqual([]);
  });

  it("a deactivated login is still sent the code; signing in with it gives the one message, and no session", async () => {
    const person = await login("customer", { banned: true, password: false });
    const refused = await answer(await signInWithCode(person.email));
    expect(refused).toEqual({ status: 403, code: "BANNED_USER", message: DEACTIVATED_MESSAGE });
    expect(codeErrorMessage(refused, "We couldn't sign you in.")).toBe(DEACTIVATED_MESSAGE);
    expect(browser.cookies.size).toBe(0);
    expect(await sessionsOf(person.userId)).toEqual([]);
    expect(await firstSignedInAt(person.userId)).toBeNull();
  });

  it("a new address signs up by code: its login is made, signed in, and the sign-in recorded", async () => {
    const email = `${unique("newcomer")}@kos.test`;
    expect((await signInWithCode(email)).status).toBe(200);
    const made = await loginByEmail(email);
    expect(await sessionsOf(made.id)).toHaveLength(1);
    expect(made.at).not.toBeNull();
  });

  it("the 4th code to one address in 10 minutes is refused; the same caller still gets one for another address", async () => {
    const ip = newCaller();
    const email = `${unique("limit")}@kos.test`;
    for (let i = 0; i < 3; i += 1) expect((await askForCode(email, ip)).status).toBe(200);
    expect((await sent()).length).toBe(3);

    const fourth = await askForCode(email.toUpperCase(), ip);
    expect(Number(fourth.headers.get("x-retry-after"))).toBeGreaterThan(0);
    const refused = await answer(fourth);
    expect(refused).toMatchObject({
      status: 429,
      message: "Too many requests. Please try again later.",
    });
    expect(codeErrorMessage(refused, "We couldn't send a code. Please try again.")).toBe(
      "Too many tries. Please wait a few minutes, then ask for a new code."
    );
    expect((await sent()).length).toBe(3);

    expect((await askForCode(`${unique("limit")}@kos.test`, ip)).status).toBe(200);
    expect((await sent()).length).toBe(4);
  });
});

describe("a code by text (the text sign-in's server actions)", () => {
  // The texted code's proofs are signed with the auth secret, which the test run doesn't set.
  beforeAll(() => {
    vi.stubEnv("BETTER_AUTH_SECRET", "db-test-secret-for-texted-code-proofs");
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("a deactivated login gets the one message, and no session; a login that isn't deactivated signs in", async () => {
    const check = twilioSaysTheCodeIsRight();
    try {
      browser.ip = newCaller();
      const banned = newPhone();
      const deactivated = await login("customer", { banned: true, phone: banned });
      expect(await verifyBookingPhoneCode(banned, "123456")).toEqual({
        success: false,
        error: DEACTIVATED_MESSAGE,
      });
      expect(await sessionsOf(deactivated.userId)).toEqual([]);
      expect(await firstSignedInAt(deactivated.userId)).toBeNull();

      // The control: the same steps sign in a number whose login isn't deactivated.
      const phone = newPhone();
      const active = await login("customer", { phone });
      expect(await verifyBookingPhoneCode(phone, "123456")).toMatchObject({
        success: true,
        data: { existingUser: true },
      });
      expect(await sessionsOf(active.userId)).toHaveLength(1);
      expect(await firstSignedInAt(active.userId)).not.toBeNull();
      expect(check).toHaveBeenCalledTimes(2);
    } finally {
      check.mockRestore();
    }
  });

  it("a guest who signed up by text is asked to choose a password, never told they were added, even after a new phone and signing out", async () => {
    const check = twilioSaysTheCodeIsRight();
    const email = `${unique("texter")}@kos.test`;
    try {
      browser.ip = newCaller();
      const verified = await verifyBookingPhoneCode(newPhone(), "123456");
      const proof = verified.data?.signUpProof;
      if (!proof) throw new Error(`no sign-up proof: ${verified.error}`);
      expect(
        await completeBookingPhoneProfile(proof, {
          firstName: "Al",
          lastName: "Wu",
          email,
        })
      ).toMatchObject({ success: true });
    } finally {
      check.mockRestore();
    }
    const guest = await loginByEmail(email);
    expect(guest.at).not.toBeNull();

    // A new phone in the profile isn't confirmed (as updateMyAccount saves it), and
    // signing out ends their only session.
    await inTransaction((tx) =>
      tx
        .update(users)
        .set({ phoneNumber: newPhone(), phoneVerified: false })
        .where(eq(users.id, guest.id))
    );
    await inTransaction((tx) => tx.delete(sessions).where(eq(sessions.userId, guest.id)));
    const [row] = await db
      .select({ emailVerified: users.emailVerified, phoneVerified: users.phoneVerified })
      .from(users)
      .where(eq(users.id, guest.id));
    expect(row).toEqual({ emailVerified: false, phoneVerified: false });
    expect(await sessionsOf(guest.id)).toEqual([]);
    expect(
      await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.userId, guest.id))
    ).toEqual([]);
    expect(await firstSignedInAt(guest.id)).toEqual(guest.at);

    outside.emails.length = 0;
    expect(
      (await call("/request-password-reset", { email, redirectTo: "/reset-password" })).status
    ).toBe(200);
    const [mail, ...more] = await sent();
    expect(more).toEqual([]);
    expect(mail.subject).toBe("Choose a password for your KOS Yachts account");
    expect(mail.text).not.toMatch(/created|added/i);
    // Its link's page knows it isn't a set-up either.
    const link = await openPasswordLink(mail.text, "Choose a password");
    expect(link).toMatchObject({ email, setup: false });
  });
});

type PasswordForm = {
  link: { token: string; email: string; setup: boolean } | null;
  /** Someone else signed in in this browser. */
  signedInAs?: string | null;
};

/**
 * Follows the password email's link as the browser does: Better Auth's
 * /reset-password/<token> checks it and sends the browser to the reset page,
 * which hands its form whose link it is, and who else is signed in here.
 * `label` is the link's words in the email's text.
 */
async function openPasswordPage(text: string, label: string): Promise<PasswordForm> {
  const href = new RegExp(`${label}: (\\S+)`).exec(text)?.[1];
  if (!href) throw new Error(`no "${label}" link in the email`);
  const link = new URL(href);
  expect(link.origin).toBe(new URL(ORIGIN).origin);
  const landed = await call(link.pathname.replace(/^\/api\/auth/, "") + link.search);
  expect(landed.status).toBe(302);
  const page = new URL(landed.headers.get("location")!, ORIGIN);
  expect(page.pathname).toBe("/reset-password");
  const form = (await ResetPasswordPage({
    searchParams: Promise.resolve(Object.fromEntries(page.searchParams)),
  })) as { props: PasswordForm };
  return form.props;
}

/** The link the reset page's form is handed (openPasswordPage). */
async function openPasswordLink(text: string, label: string): Promise<PasswordForm["link"]> {
  return (await openPasswordPage(text, label)).link;
}

/** The form's "Save": Better Auth's reset (its breached-password check answering clean), then a password sign-in. */
async function choosePassword(token: string, email: string): Promise<void> {
  const reset = await withCleanPasswordCheck(() =>
    call("/reset-password", { newPassword: PASSWORD, token })
  );
  expect(await answer(reset)).toEqual({ status: 200, code: undefined, message: undefined });
  expect((await signInWithPassword(email)).status).toBe(200);
}

describe("set-up and reset links", () => {
  it("a new staff member: the set-up email's link, a password, signed in, and in their area", async () => {
    const staffer = await login("admin", { password: false, emailVerified: false });
    // Add person sends it the same way (userService.sendPasswordEmail).
    expect(
      (
        await call("/request-password-reset", {
          email: staffer.email,
          redirectTo: "/reset-password",
        })
      ).status
    ).toBe(200);
    const [mail, ...more] = await sent();
    expect(more).toEqual([]);
    expect(mail.subject).toBe("You've been added to KOS Yachts");
    expect(mail.text).toContain("You've been added to KOS Yachts as an admin.");
    // Its main button is plain sign-in: no email or way back in the address, so it lands in the area.
    const signIn = new URL(/Sign in with a code: (\S+)/.exec(mail.text)![1]);
    expect(`${signIn.pathname}${signIn.search}`).toBe("/sign-in");

    const link = await openPasswordLink(mail.text, "Or choose a password");
    expect(link).toMatchObject({ email: staffer.email, setup: true });
    // The link lasts one hour.
    const [row] = await db
      .select({ expiresAt: authVerifications.expiresAt })
      .from(authVerifications)
      .where(eq(authVerifications.identifier, `reset-password:${link!.token}`));
    const minutesLeft = (row.expiresAt.getTime() - Date.now()) / 60_000;
    expect(minutesLeft).toBeGreaterThan(55);
    expect(minutesLeft).toBeLessThanOrEqual(60);

    expect(await firstSignedInAt(staffer.userId)).toBeNull();
    await choosePassword(link!.token, link!.email);
    expect(await firstSignedInAt(staffer.userId)).not.toBeNull();
    expect(await open(afterSignInHref())).toBe("/admin");
    // The link is spent (opened again, the page shows its expired card), and the reset proved the email.
    expect(await openPasswordLink(mail.text, "Or choose a password")).toBeNull();
    const [after] = await db
      .select({ emailVerified: users.emailVerified })
      .from(users)
      .where(eq(users.id, staffer.userId));
    expect(after.emailVerified).toBe(true);
  });

  it("a staff member who signed in by code first can still open the link while signed in, and finish it", async () => {
    const staffer = await login("broker", { password: false, emailVerified: false });
    // The person page's "How they sign in" and ⋯ menu read the same rule as the emails.
    const shown = async () => (await userService.getAdminAccount(staffer.userId))?.signInState;
    expect(await shown()).toBe("never");
    await call("/request-password-reset", { email: staffer.email, redirectTo: "/reset-password" });
    const [setupMail] = await sent();
    expect(setupMail.subject).toBe("You've been added to KOS Yachts");

    expect((await signInWithCode(staffer.email)).status).toBe(200);
    expect(await firstSignedInAt(staffer.userId)).not.toBeNull();
    expect(await open(afterSignInHref())).toBe("/brokers");
    expect(await shown()).toBe("no-password");
    // Signed in: the sign-in pages send them on, the link's page doesn't.
    await expect(AuthLayout({ children: null })).rejects.toThrow(/^REDIRECT \/brokers$/);
    expect(PasswordLinkLayout({ children: "the form" })).toMatchObject({
      props: { children: "the form" },
    });
    const { link, signedInAs } = await openPasswordPage(setupMail.text, "Or choose a password");
    // No longer a set-up: they've signed in. It's their own link, so there's nothing to warn of.
    expect(link).toMatchObject({ email: staffer.email, setup: false });
    expect(signedInAs).toBeNull();

    await choosePassword(link!.token, link!.email);
    expect(await open(afterSignInHref())).toBe("/brokers");
    expect(await shown()).toBe("password");
  });

  it("someone else signed in in that browser is told the link signs them in as its owner", async () => {
    const staffer = await login("admin", { password: false, emailVerified: false });
    await call("/request-password-reset", { email: staffer.email, redirectTo: "/reset-password" });
    const [mail] = await sent();
    const other = await login("customer");
    expect((await signInWithPassword(other.email)).status).toBe(200);
    expect(await openPasswordPage(mail.text, "Or choose a password")).toMatchObject({
      link: { email: staffer.email, setup: true },
      signedInAs: other.email,
    });
  });

  it("Forgot password answers the same for every address, and a deactivated login is sent nothing", async () => {
    const deactivated = await login("admin", { banned: true });
    const neverSignedIn = await login("crew", {
      banned: true,
      password: false,
      emailVerified: false,
    });
    const active = await login("customer");
    const forgot = async (email: string) =>
      answer(await call("/request-password-reset", { email, redirectTo: "/reset-password" }));

    const answers = [
      await forgot(deactivated.email),
      await forgot(neverSignedIn.email),
      await forgot(active.email),
      await forgot(`${unique("nobody")}@kos.test`),
    ];
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
    expect(answers[0]).toMatchObject({ status: 200 });

    expect(await passwordEmailsTo(deactivated.email)).toEqual([]);
    expect(await passwordEmailsTo(neverSignedIn.email)).toEqual([]);
    expect(await passwordEmailsTo(active.email)).toEqual([
      { subject: "Reset your password — KOS Yachts" },
    ]);
  });
});
