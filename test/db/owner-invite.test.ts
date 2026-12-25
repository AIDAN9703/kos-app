import { randomInt } from "node:crypto";
import { hash } from "bcryptjs";
import { and, desc, eq, like, or } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import {
  accounts,
  events,
  messages,
  ownerAccountInvites,
  ownerAccountMembers,
  rateLimits,
  users,
} from "@/database/schema";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { inTransaction } from "@/shared/lib/use-case";
import { outside, unique } from "./setup";

/**
 * Owner companies' setup and invites (Batch 6), the way a browser reaches
 * them: Better Auth's own route and endpoints, the browser's cookies, and the
 * invite page's doors. Only the request's headers and cookie jar are
 * stand-ins.
 * - New owner with an email invites them straight away (logged on the
 *   owner: the invite makes them its Owner); with none, nobody.
 * - The invite page knows whether the signed-in person has the invited
 *   email, never what it is.
 * - A new account made on the invite with a password uses the invited email;
 *   back on the invite it joins, and the email is confirmed.
 * - A code emailed from the invite goes to the invited email and signs in
 *   (making the login), then it joins.
 * - Someone else signed in can't join.
 * - Forgot password from the invite: the link comes back to the invite.
 * - A used invite takes no more codes.
 */

const browser = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  /** The site's origin, as a browser sends it with a server action. */
  origin: "",
  ip: "",
  sending: [] as Promise<unknown>[],
}));

vi.mock("@vercel/functions", () => ({
  waitUntil: (work: Promise<unknown>) => {
    browser.sending.push(work);
  },
}));
// getSession is read once per request in Next; here every step is a new request.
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
  headers: async () => new Headers({ origin: browser.origin, "x-forwarded-for": browser.ip }),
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

const { GET, POST } = await import("@/app/api/auth/[...all]/route");
const { auth } = await import("@/shared/lib/auth/auth");
const { default: AfterSignInPage } = await import("@/app/after-sign-in/page");
const { afterSignInHref, withCallback } = await import("@/features/auth/client/safe-redirect");
const ownersData = await import("@/features/owner-accounts/owner-accounts.data");
const inviteSignIn = await import("@/features/owner-accounts/invite-sign-in.data");
const { OWNER_ACCOUNT_COOKIE } = await import("@/features/owner-accounts/owner-accounts.constants");

const ORIGIN = auth.options.baseURL;
const PASSWORD = "Harbour-Lights-2026!";
let passwordHash = "";
const callers: string[] = [];

beforeAll(async () => {
  passwordHash = await hash(PASSWORD, 4);
  browser.origin = ORIGIN;
  // The invite's doors call Better Auth on the server, and its nextCookies plugin
  // writes the session cookie through its own import of next/headers, which the
  // mock above can't reach. These stand in for it: the cookies the answer sets
  // go to the browser's jar.
  for (const name of ["signInEmailOTP", "signUpEmail"] as const) {
    const real = auth.api[name] as (
      input: object
    ) => Promise<{ headers: Headers; response: unknown }>;
    vi.spyOn(auth.api, name).mockImplementation((async (input: object) => {
      const { headers, response } = await real({ ...input, returnHeaders: true });
      keepCookies(headers);
      return response;
    }) as never);
  }
});

beforeEach(() => {
  browser.cookies.clear();
  browser.ip = newCaller();
});

afterAll(async () => {
  const { tryKey } = await import("@/shared/lib/auth/try-limit");
  const tries = ["invite-code", "invite-code-check", "invite-sign-up"];
  const mine = callers.flatMap((ip) => [
    like(rateLimits.key, `${ip}|%`),
    ...tries.map((what) => eq(rateLimits.key, tryKey(what, ip))),
  ]);
  if (mine.length) await db.delete(rateLimits).where(or(...mine));
});

function newCaller(): string {
  const ip = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
  callers.push(ip);
  return ip;
}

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

/** The browser's request to /api/auth/<path>: a POST with `body`, else a GET. */
async function call(path: string, body?: unknown): Promise<Response> {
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

/** /after-sign-in, opened at `href` with the browser's session: where it sends them. */
async function open(href: string): Promise<string> {
  const url = new URL(href, ORIGIN);
  expect(url.pathname).toBe("/after-sign-in");
  const error = await AfterSignInPage({
    searchParams: Promise.resolve({
      callbackUrl: url.searchParams.get("callbackUrl") ?? undefined,
    }),
  }).then(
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

/** Runs `work` with Have I Been Pwned answering clean. */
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

/** A login with a password and a confirmed email. */
async function login(role: string, email = `${unique("invite")}@kos.test`) {
  const userId = await inTransaction(async (tx) => {
    const [row] = await tx
      .insert(users)
      .values({ email, name: "Invite Test", firstName: "Invite", role, emailVerified: true })
      .returning({ id: users.id });
    await tx.insert(accounts).values({
      userId: row.id,
      providerId: "credential",
      accountId: row.id,
      password: passwordHash,
    });
    return row.id;
  });
  return { userId, email };
}

async function signInWithPassword(email: string) {
  browser.cookies.clear();
  expect((await call("/sign-in/email", { email, password: PASSWORD })).status).toBe(200);
}

/** A staff member signs in and makes a new owner with this contact email, invited. */
async function newOwnerInvited(contactEmail: string) {
  const staff = await login("admin");
  await signInWithPassword(staff.email);
  const made = await ownersData.createOwnerAccount({
    name: `Bayview ${unique("owner")}`,
    kind: "BUSINESS",
    contactEmail,
    invite: true,
  });
  browser.cookies.clear();
  const [mail] = await db
    .select({ data: messages.data })
    .from(messages)
    .where(and(eq(messages.toAddress, contactEmail), eq(messages.template, "owner.invite")))
    .orderBy(desc(messages.createdAt))
    .limit(1);
  const acceptUrl =
    (mail?.data as { payload?: { acceptUrl?: string } } | undefined)?.payload?.acceptUrl ?? "";
  const token = /\/owner-invite\/([A-Za-z0-9_-]+)$/.exec(acceptUrl)?.[1];
  if (!token) throw new Error("no invite email");
  return { ...made, token };
}

const joinHref = (token: string) => `/owner-invite/${token}?join=1`;

async function membersOf(ownerAccountId: string) {
  return db
    .select({ userId: ownerAccountMembers.userId, role: ownerAccountMembers.role })
    .from(ownerAccountMembers)
    .where(eq(ownerAccountMembers.ownerAccountId, ownerAccountId));
}

describe("New owner (Batch 6)", () => {
  it("invites the contact email straight away; with no email, nobody", async () => {
    const email = `${unique("bayview")}@owners.test`;
    const made = await newOwnerInvited(email);
    expect(made.invited).toBe(true);
    const invites = await db
      .select({ email: ownerAccountInvites.email, role: ownerAccountInvites.role })
      .from(ownerAccountInvites)
      .where(eq(ownerAccountInvites.ownerAccountId, made.ownerAccountId));
    expect(invites).toEqual([{ email, role: "OWNER" }]);
    const logged = await db
      .select({ summary: events.summary })
      .from(events)
      .where(
        and(
          eq(events.ownerAccountId, made.ownerAccountId),
          eq(events.type, EVENT_TYPES.OWNER_MEMBER_INVITED)
        )
      );
    expect(logged).toEqual([{ summary: `Invited ${email} as Owner` }]);

    const staff = await login("admin");
    await signInWithPassword(staff.email);
    const quiet = await ownersData.createOwnerAccount({
      name: `Quiet ${unique("owner")}`,
      kind: "INDIVIDUAL",
      invite: true,
    });
    expect(quiet.invited).toBeNull();
    expect(
      await db
        .select({ id: ownerAccountInvites.id })
        .from(ownerAccountInvites)
        .where(eq(ownerAccountInvites.ownerAccountId, quiet.ownerAccountId))
    ).toEqual([]);
  });
});

describe("the invite page's ways in (Batch 6)", () => {
  it("a password sign-up uses the invited email, comes back to the invite, and joins", async () => {
    const email = `${unique("al")}@owners.test`;
    const { ownerAccountId, token } = await newOwnerInvited(email);

    const before = await ownersData.previewOwnerInvite(token);
    expect(before).toMatchObject({ state: "OPEN", forViewer: false });
    expect(before?.maskedEmail).toMatch(/^a•••@owners\.test$/);

    await withCleanPasswordCheck(() =>
      inviteSignIn.signUpFromInvite(token, { firstName: "Al", lastName: "Wu", password: PASSWORD })
    );
    expect(await open(afterSignInHref(joinHref(token)))).toBe(joinHref(token));
    expect(await ownersData.previewOwnerInvite(token)).toMatchObject({ forViewer: true });

    await ownersData.acceptOwnerInvite(token);
    const [user] = await db
      .select({ id: users.id, emailVerified: users.emailVerified, firstName: users.firstName })
      .from(users)
      .where(eq(users.email, email));
    expect(user).toMatchObject({ emailVerified: true, firstName: "Al" });
    expect(await membersOf(ownerAccountId)).toEqual([{ userId: user.id, role: "OWNER" }]);
    expect(browser.cookies.get(OWNER_ACCOUNT_COOKIE)).toBe(ownerAccountId);
    expect(await ownersData.previewOwnerInvite(token)).toMatchObject({ state: "ACCEPTED" });

    // A used invite sends no more codes.
    await expect(inviteSignIn.sendInviteCode(token)).rejects.toThrow("already been used");
  });

  it("a code goes to the invited email, signs in (making the login), and then it joins", async () => {
    const email = `${unique("kim")}@owners.test`;
    const { ownerAccountId, token } = await newOwnerInvited(email);

    outside.emails.length = 0;
    await inviteSignIn.sendInviteCode(token);
    const [mail, ...more] = await sent();
    expect(more).toEqual([]);
    const code = mail.text.match(/\n\n(\d{6})\n\n/)?.[1];
    if (!code) throw new Error("no code in the email");

    await expect(inviteSignIn.signInWithInviteCode(token, "000000")).rejects.toThrow();
    await inviteSignIn.signInWithInviteCode(token, code);
    expect(await ownersData.previewOwnerInvite(token)).toMatchObject({ forViewer: true });
    await ownersData.acceptOwnerInvite(token);
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    expect(await membersOf(ownerAccountId)).toEqual([{ userId: user.id, role: "OWNER" }]);
  });

  it("someone else signed in sees it isn't theirs, and can't join", async () => {
    const { ownerAccountId, token } = await newOwnerInvited(`${unique("ana")}@owners.test`);
    const other = await login("customer");
    await signInWithPassword(other.email);
    expect(await ownersData.previewOwnerInvite(token)).toMatchObject({ forViewer: false });
    await expect(ownersData.acceptOwnerInvite(token)).rejects.toThrow("This invite is for");
    expect(await membersOf(ownerAccountId)).toEqual([]);
  });

  it("Forgot password from the invite: the emailed link comes back to the invite", async () => {
    const existing = await login("customer");
    const { token } = await newOwnerInvited(existing.email);
    outside.emails.length = 0;
    const asked = await call("/request-password-reset", {
      email: existing.email,
      redirectTo: withCallback("/reset-password", joinHref(token)),
    });
    expect(asked.status).toBe(200);
    const [mail] = (await sent()).filter((m) => /password/i.test(m.subject));
    const href = /(https?:\/\/\S+\/api\/auth\/reset-password\/\S+)/.exec(mail.text)?.[1];
    if (!href) throw new Error("no reset link in the email");
    const link = new URL(href);
    const landed = await call(link.pathname.replace(/^\/api\/auth/, "") + link.search);
    expect(landed.status).toBe(302);
    const page = new URL(landed.headers.get("location")!, ORIGIN);
    expect(page.pathname).toBe("/reset-password");
    expect(page.searchParams.get("callbackUrl")).toBe(joinHref(token));
    expect(page.searchParams.get("token")).toMatch(/^[A-Za-z0-9]+$/);
  });
});
