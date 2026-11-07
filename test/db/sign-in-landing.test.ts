import { hash } from "bcryptjs";
import { and, eq, like } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import {
  accounts,
  authVerifications,
  captainProfiles,
  ownerAccountMembers,
  users,
} from "@/database/schema";
import { inTransaction } from "@/shared/lib/use-case";
import { houseOwnerAccountId, makeOwner, outside, unique } from "./setup";

/**
 * Where signing in takes each person, with real logins: each signs
 * in through Better Auth's own endpoints (a password, or a code by email),
 * the session cookie goes into this request's jar, and the session the app
 * reads from it (customSession: roles, and owner membership from the
 * database) decides the landing. Only Next's request (cookies, redirect) is
 * a stand-in. Also the set-up and reset link's door: whose link it is,
 * before the reset, without spending it.
 */

const request = vi.hoisted(() => ({ cookies: new Map<string, string>() }));

vi.mock("@vercel/functions", () => ({ waitUntil: (work: Promise<unknown>) => work }));
// getSession is read once per request in Next; here every call is a new request.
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
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => {
      const value = request.cookies.get(name);
      return value === undefined ? undefined : { name, value };
    },
    getAll: () => [...request.cookies].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, o?: { maxAge?: number }) => {
      if (value === "" || o?.maxAge === 0) request.cookies.delete(name);
      else request.cookies.set(name, value);
    },
    delete: (name: string) => request.cookies.delete(name),
  }),
}));

const { auth } = await import("@/shared/lib/auth/auth");
const { getSession } = await import("@/shared/lib/utils/auth-utils");
const { landingFor } = await import("@/features/auth/landing");
const { getResetLink } = await import("@/features/auth/reset-link.data");
const { requireOwnerPortal } = await import("@/features/owner-dashboard/owner.data");
const { default: AfterSignInPage } = await import("@/app/after-sign-in/page");
const { default: AuthLayout } = await import("@/app/(auth)/layout");
const { default: CaptainPage } = await import("@/app/(protected)/profile/captain/page");
const { default: CrewPage } = await import("@/app/(protected)/profile/crew/page");

const PASSWORD = "Harbour-Lights-2026!";
let passwordHash = "";

beforeAll(async () => {
  passwordHash = await hash(PASSWORD, 4);
});

beforeEach(() => {
  request.cookies.clear();
});

/**
 * A login with `role` (Better Auth's comma list). With a password (a
 * credential row) unless `password: false`; email confirmed unless
 * `emailVerified: false`; its first sign-in recorded only when
 * `firstSignedInAt` is given.
 */
async function login(
  role: string,
  o: { password?: boolean; emailVerified?: boolean; firstSignedInAt?: Date } = {}
): Promise<{ userId: string; email: string }> {
  const name = unique("landing");
  const email = `${name}@kos.test`;
  const userId = await inTransaction(async (tx) => {
    const [row] = await tx
      .insert(users)
      .values({
        email,
        name: `Landing ${name}`,
        role,
        emailVerified: o.emailVerified ?? true,
        firstSignedInAt: o.firstSignedInAt ?? null,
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

async function joinOwner(userId: string, ownerAccountId: string, role: "OWNER" | "MANAGER") {
  await inTransaction((tx) =>
    tx.insert(ownerAccountMembers).values({ ownerAccountId, userId, role })
  );
}

async function captainProfile(userId: string) {
  await inTransaction((tx) => tx.insert(captainProfiles).values({ userId }));
}

/** Keeps the cookies a Better Auth answer sets, as the browser would. */
function keepCookies(headers: Headers) {
  for (const line of headers.getSetCookie()) {
    const [pair] = line.split(";");
    const at = pair.indexOf("=");
    const name = pair.slice(0, at);
    const value = decodeURIComponent(pair.slice(at + 1));
    if (value === "" || /max-age=0/i.test(line)) request.cookies.delete(name);
    else request.cookies.set(name, value);
  }
}

async function signInWithPassword(email: string, password = PASSWORD) {
  request.cookies.clear();
  const { headers } = await auth.api.signInEmail({
    body: { email, password },
    returnHeaders: true,
  });
  keepCookies(headers);
}

/**
 * A code by email: asked for, read from the outbox (off production it goes to
 * Resend's test inbox, so it's the one code email this test asked for), typed.
 */
async function signInWithCode(email: string) {
  request.cookies.clear();
  await auth.api.sendVerificationOTP({ body: { email, type: "sign-in" } });
  const code = await vi.waitFor(() => {
    const sent = outside.emails.findLast((e) => /sign-in code/i.test(e.subject));
    const found = sent?.text.match(/\b(\d{6})\b/)?.[1];
    if (!found) throw new Error("no code yet");
    return found;
  });
  const { headers } = await auth.api.signInEmailOTP({
    body: { email, otp: code },
    returnHeaders: true,
  });
  keepCookies(headers);
}

/** Where /after-sign-in sends this request's session. */
async function afterSignIn(callbackUrl?: string): Promise<string> {
  const error = await AfterSignInPage({ searchParams: Promise.resolve({ callbackUrl }) }).then(
    () => null,
    (e: unknown) => e
  );
  const match = error instanceof Error ? /^REDIRECT (.+)$/.exec(error.message) : null;
  if (!match) throw new Error(`/after-sign-in didn't redirect: ${String(error)}`);
  return match[1];
}

async function signedInUser() {
  const session = await getSession();
  if (!session) throw new Error("not signed in");
  return session.user;
}

describe("where each login lands after signing in", () => {
  it("super admins and admins land on /admin", async () => {
    for (const role of ["admin,superadmin", "admin"]) {
      const person = await login(role);
      await signInWithPassword(person.email);
      expect(landingFor(await signedInUser())).toEqual({ href: "/admin", label: "Admin" });
      expect(await afterSignIn()).toBe("/admin");
    }
  });

  it("brokers land on /brokers", async () => {
    const broker = await login("broker");
    await signInWithPassword(broker.email);
    expect(await afterSignIn()).toBe("/brokers");
  });

  it("owners and managers of an owner account land on /owner; the house account's people don't", async () => {
    const { ownerAccountId } = await makeOwner();
    const owner = await login("customer");
    await joinOwner(owner.userId, ownerAccountId, "OWNER");
    const manager = await login("customer");
    await joinOwner(manager.userId, ownerAccountId, "MANAGER");
    const houseMember = await login("customer");
    await joinOwner(houseMember.userId, await houseOwnerAccountId(), "MANAGER");

    await signInWithPassword(owner.email);
    expect(await afterSignIn()).toBe("/owner");
    await signInWithPassword(manager.email);
    expect(await afterSignIn()).toBe("/owner");
    await signInWithPassword(houseMember.email);
    expect(await afterSignIn()).toBe("/profile");
  });

  it("captains land on their dashboard, which sends one with no captain profile on to /profile", async () => {
    const captain = await login("captain");
    await captainProfile(captain.userId);
    await signInWithPassword(captain.email);
    expect(await afterSignIn()).toBe("/profile/captain");
    await expect(CaptainPage()).resolves.toBeTruthy();

    const noProfile = await login("captain");
    await signInWithPassword(noProfile.email);
    expect(await afterSignIn()).toBe("/profile/captain");
    await expect(CaptainPage()).rejects.toThrow(/^REDIRECT \/profile$/);
  });

  it("crew land on their crew page, which sends anyone else to their own area", async () => {
    const crew = await login("crew");
    await signInWithPassword(crew.email);
    expect(landingFor(await signedInUser())).toEqual({
      href: "/profile/crew",
      label: "Crew trips",
    });
    expect(await afterSignIn()).toBe("/profile/crew");
    await expect(CrewPage()).resolves.toBeTruthy();

    const guest = await login("customer");
    await signInWithPassword(guest.email);
    await expect(CrewPage()).rejects.toThrow(/^REDIRECT \/profile$/);
    const captain = await login("captain");
    await captainProfile(captain.userId);
    await signInWithPassword(captain.email);
    await expect(CrewPage()).rejects.toThrow(/^REDIRECT \/profile\/captain$/);
  });

  it("a captain who is crew too lands on the captain dashboard", async () => {
    const both = await login("captain,crew");
    await captainProfile(both.userId);
    await signInWithPassword(both.email);
    expect(await afterSignIn()).toBe("/profile/captain");
  });

  it("guests land on /profile", async () => {
    const person = await login("customer");
    await signInWithPassword(person.email);
    expect(await afterSignIn()).toBe("/profile");
  });

  it("two roles: an admin who is also an owner lands on /admin, a broker who is also a captain on /brokers", async () => {
    const { ownerAccountId } = await makeOwner();
    const adminOwner = await login("admin");
    await joinOwner(adminOwner.userId, ownerAccountId, "OWNER");
    await signInWithPassword(adminOwner.email);
    expect((await signedInUser()).isOwner).toBe(true);
    expect(await afterSignIn()).toBe("/admin");

    const brokerCaptain = await login("broker,captain");
    await captainProfile(brokerCaptain.userId);
    await signInWithPassword(brokerCaptain.email);
    expect(await afterSignIn()).toBe("/brokers");
  });

  it("a code by email ends in the same place as a password", async () => {
    const broker = await login("broker", { password: false });
    await signInWithCode(broker.email);
    expect(await afterSignIn()).toBe("/brokers");
  });

  it("a team login with a password and an unconfirmed email, signing in by code: lands in its area, and the password is gone", async () => {
    const admin = await login("admin", { emailVerified: false });
    await signInWithCode(admin.email);
    expect(await afterSignIn()).toBe("/admin");
    const credential = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.userId, admin.userId), eq(accounts.providerId, "credential")));
    expect(credential).toEqual([]);
  });

  it("a page asked for wins; the home page, a sign-in page or another site don't", async () => {
    const guest = await login("customer");
    await signInWithPassword(guest.email);
    expect(await afterSignIn("/profile/trips/KOS-1042")).toBe("/profile/trips/KOS-1042");
    for (const nothing of ["/", "/sign-in?callbackUrl=%2Fadmin", "https://evil.com"]) {
      expect(await afterSignIn(nothing)).toBe("/profile");
    }
  });

  it("with no session, /after-sign-in goes back to sign in, keeping the page asked for", async () => {
    expect(await afterSignIn("/owner-invite/tok")).toBe(
      `/sign-in?callbackUrl=${encodeURIComponent("/owner-invite/tok")}`
    );
  });

  it("a signed-in person on a sign-in page goes to the same place", async () => {
    const admin = await login("admin");
    await signInWithPassword(admin.email);
    await expect(AuthLayout({ children: null })).rejects.toThrow(/^REDIRECT \/admin$/);
  });

  it("the owner portal sends someone who isn't in an owner account to their own area", async () => {
    const broker = await login("broker");
    await signInWithPassword(broker.email);
    await expect(requireOwnerPortal()).rejects.toThrow(/^REDIRECT \/brokers$/);
    const guest = await login("customer");
    await signInWithPassword(guest.email);
    await expect(requireOwnerPortal()).rejects.toThrow(/^REDIRECT \/profile$/);
  });
});

describe("the set-up and reset link's door", () => {
  /** Asks for the link as Forgot password and Add person do; its token, from Better Auth's own row. */
  async function linkFor(userId: string, email: string): Promise<string> {
    await auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } });
    const [row] = await db
      .select({ identifier: authVerifications.identifier })
      .from(authVerifications)
      .where(
        and(
          eq(authVerifications.value, userId),
          like(authVerifications.identifier, "reset-password:%")
        )
      );
    if (!row) throw new Error("no reset link was made");
    return row.identifier.slice("reset-password:".length);
  }

  it("names a login an admin made that has never signed in as a set-up", async () => {
    const staffer = await login("admin", { password: false, emailVerified: false });
    const token = await linkFor(staffer.userId, staffer.email);
    expect(await getResetLink(token)).toEqual({ email: staffer.email, setup: true });
    // Reading it again: nothing was spent.
    expect(await getResetLink(token)).toEqual({ email: staffer.email, setup: true });
  });

  it("isn't a set-up for a login with a password, or one that signs in by code", async () => {
    const withPassword = await login("broker");
    expect(await getResetLink(await linkFor(withPassword.userId, withPassword.email))).toEqual({
      email: withPassword.email,
      setup: false,
    });
    const codeGuest = await login("customer", { password: false });
    expect(await getResetLink(await linkFor(codeGuest.userId, codeGuest.email))).toEqual({
      email: codeGuest.email,
      setup: false,
    });
  });

  it("isn't a set-up for a code guest who has signed in, with nothing confirmed now and no session", async () => {
    // Their email an admin changed, their phone a new one: only the first sign-in shows it.
    const guest = await login("customer", {
      password: false,
      emailVerified: false,
      firstSignedInAt: new Date("2026-10-20T15:00:00Z"),
    });
    expect(await getResetLink(await linkFor(guest.userId, guest.email))).toEqual({
      email: guest.email,
      setup: false,
    });
  });

  it("knows nothing of a wrong, malformed or expired token", async () => {
    expect(await getResetLink("noSuchToken000000000000")).toBeNull();
    expect(await getResetLink("../../etc")).toBeNull();
    expect(await getResetLink(undefined)).toBeNull();
    expect(await getResetLink(["a", "b"])).toBeNull();

    const guest = await login("customer");
    const token = await linkFor(guest.userId, guest.email);
    await inTransaction((tx) =>
      tx
        .update(authVerifications)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(eq(authVerifications.identifier, `reset-password:${token}`))
    );
    expect(await getResetLink(token)).toBeNull();
  });

  it("choosing a password with a set-up link, then signing in with it, lands the new staff member in their area", async () => {
    const staffer = await login("admin", { password: false, emailVerified: false });
    const token = await linkFor(staffer.userId, staffer.email);
    const link = await getResetLink(token);
    expect(link).toEqual({ email: staffer.email, setup: true });

    // Better Auth checks a new password against Have I Been Pwned: a clean answer.
    const offline = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: unknown) =>
      String(input).startsWith("https://api.pwnedpasswords.com/")
        ? new Response("", { status: 200 })
        : offline(input as RequestInfo)
    );
    try {
      await auth.api.resetPassword({ body: { newPassword: PASSWORD, token } });
    } finally {
      vi.stubGlobal("fetch", offline);
    }
    // The link is spent; the browser signs in with the email the door gave it.
    expect(await getResetLink(token)).toBeNull();
    await signInWithPassword(link!.email);
    expect(await afterSignIn()).toBe("/admin");
  });
});
