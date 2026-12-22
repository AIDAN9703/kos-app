import { and, eq, like } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { accounts, authVerifications, messages, sessions, users } from "@/database/schema";
import { DEACTIVATED_MESSAGE } from "@/features/auth/deactivated";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { InvalidFields } from "@/shared/lib/errors";
import { inTransaction } from "@/shared/lib/use-case";
import { dropAccessAlerts } from "./access-alerts";
import { makeLogin, newPhone, outside, PASSWORD, sessionOf, signInForReal, unique } from "./setup";

/**
 * The password emails and the deactivated refusal, through the app's real
 * Better Auth on the test branch. Only the staff session the doors check is
 * a stand-in; Better Auth's own admin calls (create a login, give a role)
 * check a real super admin's session cookie.
 * - Settings > Workspace members > Invite (an admin, Finance) and Add person > Broker: the
 *   set-up email straight away, naming the level or the team, a code to sign
 *   in and an optional password, and Resend invite sends it again. Broker
 *   isn't a team level.
 * - Add person > Captain or Crew: nothing at first; the set-up email goes once
 *   the profile is saved, so it names captain or crew.
 * - Forgot password: "choose a password" for a guest who came in by a code,
 *   even once their email and phone are changed and their sessions are gone
 *   (their first sign-in is recorded on the login), the reset for a password,
 *   and nothing for a deactivated login.
 * - A session someone else opened as them (impersonation) isn't their first
 *   sign-in.
 * - A deactivated login, by password and by email code: BANNED_USER with the
 *   one deactivated message, and no session. Deactivating spends a link
 *   already sent.
 */

const request = vi.hoisted(() => ({
  user: null as SessionUser | null,
  headers: new Headers(),
  /** The account emails' sends, kept alive with waitUntil: awaited before reading the outbox. */
  sending: [] as Promise<unknown>[],
}));

vi.mock("@vercel/functions", () => ({
  waitUntil: (work: Promise<unknown>) => {
    request.sending.push(work);
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => request.headers,
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  const me = () => {
    if (!request.user) throw new Denied("Not authenticated", 401);
    return request.user;
  };
  return {
    assertCan: async (asked: Parameters<typeof rolesCan>[1]) => {
      const user = me();
      if (!rolesCan(user.roles, asked)) throw new Denied();
      return user;
    },
    can: (user: SessionUser, asked: Parameters<typeof rolesCan>[1]) => rolesCan(user.roles, asked),
  };
});

const { auth } = await import("@/shared/lib/auth/auth");
const userDoors = await import("@/features/users/user.data");
const brokerDoors = await import("@/features/commissions/brokers.data");
const profiles = await import("@/features/profiles/profiles.data");
const { getResetLink } = await import("@/features/auth/reset-link.data");
const { userService } = await import("@/features/users/user.service");

/**
 * Every account email this test sent, once its sends have finished: not the
 * super admins' access alerts (test/db/team.test.ts reads those).
 */
async function sent() {
  await Promise.all(request.sending.splice(0));
  await dropAccessAlerts();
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

/** Forgot password, as the page asks for it. */
async function forgotPassword(email: string) {
  await auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } });
}

/** A new login's address, as Add person and Invite type it. */
const newEmail = () => `${unique("added")}@kos.test`;

/** Add person > Captain or Crew: a login with no role yet. */
const addPerson = (email: string) =>
  userDoors.createUser({ firstName: "Dana", lastName: "Reyes", email, phoneNumber: null });

/** Settings > Workspace members > Invite, as the sheet sends it. */
const invite = (email: string, access: "admin" | "finance") =>
  userDoors.inviteToTeam({
    firstName: "Dana",
    lastName: "Reyes",
    email,
    phoneNumber: null,
    access,
  });

async function loginId(email: string): Promise<string> {
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  return row.id;
}

/** A guest who signs up and in with an emailed code, as the sign-in page does: a session, no password. */
async function codeGuest(): Promise<string> {
  const email = `${unique("guest")}@kos.test`;
  await auth.api.sendVerificationOTP({ body: { email, type: "sign-in" } });
  const [codeMail] = await sent();
  const code = codeMail.text.match(/\n\n(\d{6})\n\n/)![1];
  await auth.api.signInEmailOTP({ body: { email, otp: code } });
  outside.emails.length = 0;
  return email;
}

/** When this login first signed in, as recorded on it (null: never). */
async function firstSignedInAt(userId: string): Promise<Date | null> {
  const [row] = await db
    .select({ at: users.firstSignedInAt })
    .from(users)
    .where(eq(users.id, userId));
  return row.at;
}

const sessionsOf = (userId: string) =>
  db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId));

/** The tokens of the set-up and reset links waiting for this login (Better Auth's own rows). */
async function linksOf(userId: string): Promise<string[]> {
  const rows = await db
    .select({ identifier: authVerifications.identifier })
    .from(authVerifications)
    .where(
      and(
        eq(authVerifications.value, userId),
        like(authVerifications.identifier, "reset-password:%")
      )
    );
  return rows.map((row) => row.identifier.slice("reset-password:".length));
}

beforeAll(async () => {
  // A super admin, signed in for real: Better Auth checks this cookie on its admin calls.
  const admin = await makeLogin({ roles: ["admin", "superadmin"], password: true });
  request.headers = await signInForReal(admin.email);
  request.user = sessionOf(admin.id, ["admin", "superadmin"]);
  await sent();
});

describe("Settings > Workspace members > Invite and Add person > Broker", () => {
  it("emails an admin straight away: added as an admin, a code to sign in, a password optional", async () => {
    const email = newEmail();
    const result = await invite(email, "admin");
    expect(result).toMatchObject({ outcome: "invited", email: "sent", accessIncomplete: false });

    const [mail, ...more] = await sent();
    expect(more).toEqual([]);
    expect(mail.subject).toBe("You've been added to KOS Yachts");
    expect(mail.text).toContain("Hi Dana,");
    expect(mail.text).toContain("You've been added to KOS Yachts as an admin.");
    expect(mail.text).toContain(
      `To sign in, enter ${email} on the sign-in page and we'll email you a code. You don't need a password.`
    );
    expect(mail.text).toMatch(/Sign in with a code: https?:\/\/[^\s]+\/sign-in\n/);
    expect(mail.text).toMatch(
      /Or choose a password: https?:\/\/[^\s]+\/api\/auth\/reset-password\/\w+\?callbackURL=%2Freset-password/
    );
    expect(mail.text).not.toContain(`sign-in?`);
    expect(await passwordEmailsTo(email)).toEqual([{ subject: "You've been added to KOS Yachts" }]);
    // Not signed in yet: nothing is recorded, and the person page says so.
    const id = await loginId(email);
    expect(await firstSignedInAt(id)).toBeNull();
    expect((await userService.getAdminAccount(id))?.signInState).toBe("never");
  });

  it("emails a Finance invite straight away, naming the team, and Resend invite sends it again", async () => {
    const email = newEmail();
    const result = await invite(email, "finance");
    expect(result).toMatchObject({ outcome: "invited", email: "sent" });

    const [mail, ...more] = await sent();
    expect(more).toEqual([]);
    expect(mail.subject).toBe("You've been added to KOS Yachts");
    expect(mail.text).toContain("You've been added to KOS Yachts as part of the finance team.");
    expect(mail.text).toContain(`To sign in, enter ${email} on the sign-in page`);
    expect(await passwordEmailsTo(email)).toEqual([{ subject: "You've been added to KOS Yachts" }]);
    outside.emails.length = 0;

    // Resend invite: the same set-up email again, as they still haven't signed in.
    const id = await loginId(email);
    await expect(userDoors.sendUserPasswordEmail(id)).resolves.toBe("setup");
    const [again, ...others] = await sent();
    expect(others).toEqual([]);
    expect(again.subject).toBe("You've been added to KOS Yachts");
    outside.emails.length = 0;
  });

  it("names a broker (Add person > Broker), and invites no broker to the team", async () => {
    const email = newEmail();
    await brokerDoors.addBroker({
      firstName: "Dana",
      lastName: "Reyes",
      email,
      phoneNumber: null,
      commissionPercent: "10",
    });
    const [mail, ...more] = await sent();
    expect(more).toEqual([]);
    expect(mail.text).toContain("Hi Dana,");
    expect(mail.text).toContain("You've been added to KOS Yachts as a broker.");
    outside.emails.length = 0;

    const staffEmail = newEmail();
    await expect(invite(staffEmail, "broker" as unknown as "admin")).rejects.toBeInstanceOf(
      InvalidFields
    );
    expect(await sent()).toEqual([]);
  });
});

describe("Add person > Captain or Crew", () => {
  it("emails nothing at first, then the set-up email once the captain profile is saved", async () => {
    const email = newEmail();
    expect(await addPerson(email)).toEqual({ id: expect.any(String) });
    expect(await sent()).toEqual([]);

    const id = await loginId(email);
    await expect(profiles.promoteToCaptain(id, { uscgLicensed: false }, true)).resolves.toBe(
      "sent"
    );
    const [mail, ...more] = await sent();
    expect(more).toEqual([]);
    expect(mail.subject).toBe("You've been added to KOS Yachts");
    expect(mail.text).toContain("You've been added to KOS Yachts as a captain.");
    expect(mail.text).toContain(`enter ${email} on the sign-in page`);

    // Still not signed in: Forgot password sends the set-up email again.
    expect(await firstSignedInAt(id)).toBeNull();
    outside.emails.length = 0;
    await forgotPassword(email);
    const [again, ...others] = await sent();
    expect(others).toEqual([]);
    expect(again.subject).toBe("You've been added to KOS Yachts");
  });

  it("says crew for a crew member", async () => {
    const email = newEmail();
    await addPerson(email);
    await expect(profiles.promoteToCrew(await loginId(email), {}, true)).resolves.toBe("sent");
    const [mail] = await sent();
    expect(mail.text).toContain("You've been added to KOS Yachts as crew.");
  });

  it("sends nothing when the profile is saved from the ⋯ menu instead (not Add person's next step)", async () => {
    const email = newEmail();
    await addPerson(email);
    await expect(profiles.promoteToCrew(await loginId(email), {})).resolves.toBeNull();
    expect(await sent()).toEqual([]);
  });

  it("sends nothing after the profile once they've signed in", async () => {
    const guest = await makeLogin({ emailVerified: true });
    await expect(profiles.promoteToCrew(guest.id, {}, true)).resolves.toBeNull();
    expect(await sent()).toEqual([]);
  });
});

describe("Forgot password", () => {
  it("a guest who came in by an email code is asked to choose a password, never told one was made", async () => {
    const email = await codeGuest();

    await forgotPassword(email);
    const [mail, ...more] = await sent();
    expect(more).toEqual([]);
    expect(mail.subject).toBe("Choose a password for your KOS Yachts account");
    expect(mail.text).toContain(
      "Here's your link to choose a password for your KOS Yachts account."
    );
    expect(mail.text).not.toMatch(/created|added/i);
  });

  it("a code guest whose email and phone an admin changed, with no session left, still isn't told they were added", async () => {
    const before = new Date();
    const guest = await loginId(await codeGuest());
    // The real sign-in recorded their first one.
    const signedIn = await firstSignedInAt(guest);
    expect(signedIn).not.toBeNull();
    expect(signedIn!.getTime()).toBeGreaterThanOrEqual(before.getTime() - 5_000);
    // A phone they had confirmed, so every other mark goes below.
    await inTransaction((tx) =>
      tx
        .update(users)
        .set({ phoneNumber: newPhone(), phoneVerified: true })
        .where(eq(users.id, guest))
    );

    // An admin changes both: neither is confirmed now, and they have no password or Google.
    const changed = `${unique("guest")}@kos.test`;
    await userDoors.updateUserDetails(guest, { email: changed, phoneNumber: newPhone() });
    // Signed out everywhere (sign-out, a deactivation, the clean-up): no session shows it either.
    await inTransaction((tx) => tx.delete(sessions).where(eq(sessions.userId, guest)));
    const [row] = await db
      .select({ emailVerified: users.emailVerified, phoneVerified: users.phoneVerified })
      .from(users)
      .where(eq(users.id, guest));
    expect(row).toEqual({ emailVerified: false, phoneVerified: false });
    expect(await sessionsOf(guest)).toEqual([]);
    expect(
      await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.userId, guest))
    ).toEqual([]);
    expect(await firstSignedInAt(guest)).toEqual(signedIn);

    await forgotPassword(changed);
    const [mail, ...more] = await sent();
    expect(more).toEqual([]);
    expect(mail.subject).toBe("Choose a password for your KOS Yachts account");
    // The link's page and the person page agree.
    const [token] = await linksOf(guest);
    expect(await getResetLink(token)).toEqual({ email: changed, setup: false });
    expect((await userService.getAdminAccount(guest))?.signInState).toBe("no-password");
    expect(await userDoors.sendUserPasswordEmail(guest)).toBe("choose-password");
    expect((await sent()).map((m) => m.subject)).toEqual([
      "Choose a password for your KOS Yachts account",
      "Choose a password for your KOS Yachts account",
    ]);
  });

  it("a password login gets the reset", async () => {
    const login = await makeLogin({ password: true });
    await forgotPassword(login.email);
    const [mail] = await sent();
    expect(mail.subject).toBe("Reset your password — KOS Yachts");
  });

  it("a deactivated login gets nothing, with or without a password, and answers the same", async () => {
    const withPassword = await makeLogin({ banned: true, password: true });
    const neverSignedIn = await makeLogin({ banned: true, emailVerified: false });
    for (const login of [withPassword, neverSignedIn]) {
      await expect(
        auth.api.requestPasswordReset({
          body: { email: login.email, redirectTo: "/reset-password" },
        })
      ).resolves.toMatchObject({ status: true });
      expect(await passwordEmailsTo(login.email)).toEqual([]);
    }
    expect(await sent()).toEqual([]);
    // The admin's ⋯ menu hides it; the door refuses it too.
    await expect(userDoors.sendUserPasswordEmail(withPassword.id)).rejects.toThrow(
      "They're deactivated, so they can't be sent one. Reactivate them first."
    );
    expect(await sent()).toEqual([]);
  });
});

describe("a session someone else opens as them", () => {
  it("isn't their first sign-in: a login an admin made still reads as never signed in", async () => {
    const email = newEmail();
    await addPerson(email);
    const id = await loginId(email);
    // The super admin's real session opens one as them (Better Auth's impersonation,
    // off over HTTP, callable on the server).
    const { session } = await auth.api.impersonateUser({
      body: { userId: id },
      headers: request.headers,
    });
    expect(session).toMatchObject({ userId: id, impersonatedBy: request.user!.id });
    expect(await sessionsOf(id)).toHaveLength(1);
    expect(await firstSignedInAt(id)).toBeNull();

    // Only that session left a trace, and it isn't theirs: Forgot password still sets them up.
    await forgotPassword(email);
    const [mail, ...more] = await sent();
    expect(more).toEqual([]);
    expect(mail.subject).toBe("You've been added to KOS Yachts");
  });
});

describe("deactivating", () => {
  it("spends a set-up or reset link already in their inbox", async () => {
    const login = await makeLogin({ password: true });
    await forgotPassword(login.email);
    await sent();
    const [token, ...more] = await linksOf(login.id);
    expect(more).toEqual([]);
    expect(await getResetLink(token)).toEqual({ email: login.email, setup: false });

    await userDoors.setUserDeactivated(login.id, true);
    expect(await linksOf(login.id)).toEqual([]);
    expect(await getResetLink(token)).toBeNull();
  });
});

describe("a deactivated login signing in", () => {
  it("by password: BANNED_USER with the deactivated message, and no session", async () => {
    const login = await makeLogin({ banned: true, password: true });
    await expect(
      auth.api.signInEmail({ body: { email: login.email, password: PASSWORD } })
    ).rejects.toMatchObject({ body: { code: "BANNED_USER", message: DEACTIVATED_MESSAGE } });
    // A wrong password still says only that.
    await expect(
      auth.api.signInEmail({ body: { email: login.email, password: "not-the-password" } })
    ).rejects.toMatchObject({ body: { code: "INVALID_EMAIL_OR_PASSWORD" } });
    expect(await sessionsOf(login.id)).toEqual([]);
    expect(await firstSignedInAt(login.id)).toBeNull();
  });

  it("by email code: the code is still sent, then BANNED_USER with the deactivated message", async () => {
    const login = await makeLogin({ banned: true });
    await auth.api.sendVerificationOTP({ body: { email: login.email, type: "sign-in" } });
    const [codeMail] = await sent();
    const code = codeMail.text.match(/\n\n(\d{6})\n\n/)![1];
    await expect(
      auth.api.signInEmailOTP({ body: { email: login.email, otp: code } })
    ).rejects.toMatchObject({ body: { code: "BANNED_USER", message: DEACTIVATED_MESSAGE } });
    expect(await sessionsOf(login.id)).toEqual([]);
    expect(await firstSignedInAt(login.id)).toBeNull();
  });
});
