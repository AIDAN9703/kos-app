import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { brokers, events, users } from "@/database/schema";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { deleteLogin } from "@/features/users/use-cases";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { parseRoles, type Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { makeLogin, outside, sessionOf, signInForReal, unique } from "./setup";

/**
 * Settings > Workspace members (PORTALS 3.5), through its doors and the app's real
 * Better Auth on the test branch. Only the session the doors check is a
 * stand-in; Better Auth's own admin calls (make a login with its roles)
 * check a real super admin's session cookie.
 * - Invite: a new email gets a login at that level, one set-up email
 *   naming it, and a role change logged on whoever invited them. An email
 *   that already has a login is asked about first (nothing changes), then
 *   given the level, emailed only if it never signed in. A broker's or a
 *   team login's email is refused.
 * - The list: every staff login with its level and status (Invited dated by
 *   the role change that put them on, Active, Deactivated); Operations read
 *   it and change nothing; Marketing are refused it.
 * - Access: a level replaces Broker on an older login that is both; Broker
 *   off keeps the level; No admin access keeps captain and crew; Broker
 *   can't be turned on for a deactivated login.
 * - Withdraw: deletes a fresh invite's login; a captain given Operations who
 *   never signed in keeps theirs (not offered, and the door refuses). The
 *   delete checks again under its lock (bareInviteOnly), so a login that
 *   signed in or gained a role after the door's check keeps it.
 * Written against the fixtures in ./setup and not yet run (npm run test:db).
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
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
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
    assertSignedIn: async () => me(),
    assertCan: async (asked: Parameters<typeof rolesCan>[1]) => {
      const user = me();
      if (!rolesCan(user.roles, asked)) throw new Denied();
      return user;
    },
    can: (user: SessionUser, asked: Parameters<typeof rolesCan>[1]) => rolesCan(user.roles, asked),
    hasRole: (user: SessionUser, role: Role) => user.roles.includes(role),
    authRequestHeaders: async () => request.headers,
  };
});

const userDoors = await import("@/features/users/user.data");
const { getTeamPage } = await import("@/features/team/team.data");

/** The super admin who signed in for real, as the doors see them. */
let boss: { id: string; name: string };

/** Every account email this test sent, once its sends have finished. */
async function sent() {
  await Promise.all(request.sending.splice(0));
  return outside.emails.splice(0);
}

const newEmail = () => `${unique("team")}@kos.test`;

const invite = (email: string, access: "superadmin" | "admin" | "ops" | "finance" | "marketing") =>
  userDoors.inviteToTeam({
    firstName: "Dana",
    lastName: "Reyes",
    email,
    phoneNumber: null,
    access,
  });

async function rolesOf(userId: string): Promise<Role[]> {
  const [row] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId));
  return parseRoles(row.role).sort();
}

async function loginExists(userId: string): Promise<boolean> {
  const rows = await db.select({ id: users.id }).from(users).where(eq(users.id, userId));
  return rows.length === 1;
}

/** Signs in (for the doors) as a fresh login with these roles. */
async function signInAs(roles: Role[]): Promise<void> {
  const login = await makeLogin({ roles });
  request.user = sessionOf(login.id, roles);
}

/** Back to the real super admin. */
const asBoss = () => {
  request.user = sessionOf(boss.id, ["admin", "superadmin"]);
};

/** A member of the Workspace members page, by login. */
async function memberOf(userId: string) {
  const page = await getTeamPage();
  return page.members.find((m) => m.userId === userId);
}

beforeAll(async () => {
  // A super admin, signed in for real: Better Auth checks this cookie on its admin calls.
  const admin = await makeLogin({ roles: ["admin", "superadmin"], password: true });
  request.headers = await signInForReal(admin.email);
  boss = { id: admin.id, name: admin.name };
  asBoss();
  await sent();
});

describe("Invite", () => {
  it("makes an Operations login, sends one set-up email naming the team, and logs who invited them", async () => {
    asBoss();
    const email = newEmail();
    const result = await invite(email, "ops");
    expect(result).toMatchObject({ outcome: "invited", email: "sent", accessIncomplete: false });
    const userId = result.outcome === "invited" ? result.userId : "";
    expect(await rolesOf(userId)).toEqual(["ops"]);

    const [mail, ...more] = await sent();
    expect(more).toEqual([]);
    expect(mail.subject).toBe("You've been added to KOS Yachts");
    expect(mail.text).toContain("Hi Dana,");
    expect(mail.text).toContain("You've been added to KOS Yachts as part of the operations team.");
    expect(mail.text).toContain(`To sign in, enter ${email} on the sign-in page`);

    const logged = await db
      .select({ actor: events.actorUserId, after: events.after })
      .from(events)
      .where(and(eq(events.subjectUserId, userId), eq(events.type, EVENT_TYPES.ROLES_CHANGED)));
    expect(logged).toEqual([{ actor: boss.id, after: { roles: ["ops"] } }]);

    // On the list: Invited, dated by that change and by whom.
    expect(await memberOf(userId)).toMatchObject({
      access: "ops",
      status: "invited",
      addedBy: boss.name,
      canWithdraw: true,
    });
  });

  it("makes a super admin an admin and a super admin, as every super admin login is", async () => {
    asBoss();
    const result = await invite(newEmail(), "superadmin");
    const userId = result.outcome === "invited" ? result.userId : "";
    expect(await rolesOf(userId)).toEqual(["admin", "superadmin"]);
    expect(await memberOf(userId)).toMatchObject({ access: "superadmin", status: "invited" });
    await sent();
  });

  it("asks first about an email that is a guest's, then gives it the level without an email once they've signed in", async () => {
    asBoss();
    const guest = await makeLogin({ emailVerified: true });
    const asked = await invite(guest.email.toUpperCase(), "finance");
    expect(asked).toEqual({
      outcome: "exists",
      userId: guest.id,
      name: guest.name,
      signedIn: true,
    });
    expect(await rolesOf(guest.id)).toEqual(["customer"]);

    const given = await userDoors.inviteToTeam({
      firstName: "Dana",
      lastName: "Reyes",
      email: guest.email,
      phoneNumber: null,
      access: "finance",
      existing: true,
    });
    expect(given).toEqual({
      outcome: "granted",
      userId: guest.id,
      name: guest.name,
      email: "none",
    });
    // A level replaces the default guest role (mergeAssignableRoles keeps only captain and crew).
    expect(await rolesOf(guest.id)).toEqual(["finance"]);
    expect(await sent()).toEqual([]);
    expect(await memberOf(guest.id)).toMatchObject({ access: "finance", status: "active" });
  });

  it("refuses the email of a broker or of someone already a workspace member", async () => {
    asBoss();
    const broker = await makeLogin({ roles: ["broker"] });
    await expect(invite(broker.email, "ops")).rejects.toThrow("They're a broker.");
    const staff = await makeLogin({ roles: ["admin"] });
    await expect(invite(staff.email, "ops")).rejects.toThrow("They're already a workspace member.");
    expect(await rolesOf(broker.id)).toEqual(["broker"]);
    expect(await rolesOf(staff.id)).toEqual(["admin"]);
    expect(await sent()).toEqual([]);
  });

  it("is refused to an admin and to Operations", async () => {
    for (const roles of [["admin"], ["ops"]] as Role[][]) {
      await signInAs(roles);
      await expect(invite(newEmail(), "ops"), roles.join()).rejects.toBeInstanceOf(AccessDenied);
    }
    expect(await sent()).toEqual([]);
  });
});

describe("the Workspace members page", () => {
  it("lists active, invited and deactivated staff, and no one off the team", async () => {
    asBoss();
    const active = await makeLogin({ roles: ["admin"] });
    const gone = await makeLogin({ roles: ["ops"], banned: true });
    const fresh = await makeLogin({ roles: ["marketing"], emailVerified: false });
    const broker = await makeLogin({ roles: ["broker"] });
    const page = await getTeamPage();
    expect(page.canManage).toBe(true);
    const ours = new Map(page.members.map((m) => [m.userId, m]));
    expect(ours.get(active.id)).toMatchObject({ access: "admin", status: "active" });
    expect(ours.get(gone.id)).toMatchObject({ access: "ops", status: "deactivated" });
    expect(ours.get(fresh.id)).toMatchObject({ access: "marketing", status: "invited" });
    expect(ours.has(broker.id)).toBe(false);
    expect(ours.get(boss.id)).toMatchObject({ isSelf: true, access: "superadmin" });
    // Deactivated after everyone else.
    const at = (id: string) => page.members.findIndex((m) => m.userId === id);
    expect(at(gone.id)).toBeGreaterThan(at(fresh.id));
  });

  it("lets Operations and Finance read it and manage nothing", async () => {
    const fresh = await makeLogin({ roles: ["ops"], emailVerified: false });
    for (const roles of [["ops"], ["finance"]] as Role[][]) {
      await signInAs(roles);
      const page = await getTeamPage({ grant: fresh.id });
      expect(page.canManage, roles.join()).toBe(false);
      expect(page.grant, roles.join()).toBeNull();
      expect(page.members.find((m) => m.userId === fresh.id)?.canWithdraw, roles.join()).toBe(
        false
      );
    }
  });

  it("is refused to Marketing, a broker and a guest", async () => {
    for (const roles of [["marketing"], ["broker"], ["customer"]] as Role[][]) {
      await signInAs(roles);
      await expect(getTeamPage(), roles.join()).rejects.toBeInstanceOf(AccessDenied);
    }
  });

  it("hands a super admin the login to add from its page, with why it can't be when it can't", async () => {
    asBoss();
    const guest = await makeLogin({ emailVerified: false });
    expect((await getTeamPage({ grant: guest.id })).grant).toEqual({
      userId: guest.id,
      name: guest.name,
      email: guest.email,
      signedIn: false,
      refusal: null,
    });
    const broker = await makeLogin({ roles: ["broker"] });
    expect((await getTeamPage({ grant: broker.id })).grant?.refusal).toMatch(/^They're a broker\./);
    expect((await getTeamPage({ grant: "not-an-id" })).grant).toBeNull();
  });
});

describe("access", () => {
  it("takes the level away and keeps captain and crew", async () => {
    asBoss();
    const login = await makeLogin({ roles: ["ops", "captain", "crew"] });
    await expect(userDoors.setTeamAccess(login.id, null)).resolves.toMatchObject({ left: true });
    expect(await rolesOf(login.id)).toEqual(["captain", "crew"]);
    expect(await memberOf(login.id)).toBeUndefined();
  });

  it("gives an older login that is staff and a broker a level, which turns Broker off", async () => {
    asBoss();
    for (const roles of [
      ["admin", "broker"],
      ["admin", "broker", "superadmin"],
    ] as Role[][]) {
      const login = await makeLogin({ roles });
      await inTransaction((tx) =>
        tx.insert(brokers).values({ userId: login.id, name: login.name, email: login.email })
      );
      expect((await memberOf(login.id))?.alsoBroker, roles.join()).toBe(true);
      await expect(userDoors.setTeamAccess(login.id, "ops"), roles.join()).resolves.toMatchObject({
        brokerOff: true,
      });
      expect(await rolesOf(login.id), roles.join()).toEqual(["ops"]);
      const [record] = await db
        .select({ active: brokers.isActive })
        .from(brokers)
        .where(eq(brokers.userId, login.id));
      expect(record.active, roles.join()).toBe(false);
    }
  });

  it("turns Broker off an older login and keeps its level, and never turns Broker on for a team login", async () => {
    asBoss();
    const login = await makeLogin({ roles: ["admin", "broker", "superadmin"] });
    await userDoors.setBrokerAccess(login.id, false);
    expect(await rolesOf(login.id)).toEqual(["admin", "superadmin"]);
    await expect(userDoors.setBrokerAccess(login.id, true)).rejects.toThrow(
      "They're a workspace member."
    );
    expect(await rolesOf(login.id)).toEqual(["admin", "superadmin"]);
  });

  it("never turns Broker on for a deactivated login, and makes no broker record", async () => {
    asBoss();
    const gone = await makeLogin({ banned: true });
    await expect(userDoors.setBrokerAccess(gone.id, true)).rejects.toThrow(
      "That account is deactivated."
    );
    expect(await rolesOf(gone.id)).toEqual(["customer"]);
    const records = await db.select().from(brokers).where(eq(brokers.userId, gone.id));
    expect(records).toEqual([]);
  });

  it("gives a captain who never signed in a level and emails them how to sign in", async () => {
    asBoss();
    const captain = await makeLogin({ roles: ["captain"], emailVerified: false });
    await expect(userDoors.setTeamAccess(captain.id, "ops")).resolves.toMatchObject({
      joined: true,
      email: "sent",
    });
    expect(await rolesOf(captain.id)).toEqual(["captain", "ops"]);
    const [mail, ...more] = await sent();
    expect(more).toEqual([]);
    expect(mail.text).toContain("as part of the operations team and a captain.");
  });

  it("is refused to an admin and to Operations", async () => {
    const login = await makeLogin({ roles: ["ops"] });
    for (const roles of [["admin"], ["ops"]] as Role[][]) {
      await signInAs(roles);
      await expect(userDoors.setTeamAccess(login.id, "admin")).rejects.toBeInstanceOf(AccessDenied);
      await expect(userDoors.setBrokerAccess(login.id, false)).rejects.toBeInstanceOf(AccessDenied);
    }
    expect(await rolesOf(login.id)).toEqual(["ops"]);
  });
});

describe("Withdraw", () => {
  it("deletes a fresh invite's login", async () => {
    asBoss();
    const result = await invite(newEmail(), "finance");
    const userId = result.outcome === "invited" ? result.userId : "";
    await sent();
    await userDoors.withdrawTeamInvite(userId);
    expect(await loginExists(userId)).toBe(false);
  });

  it("isn't offered for a captain who never signed in and was given Operations, and the door refuses", async () => {
    asBoss();
    const captain = await makeLogin({ roles: ["captain"], emailVerified: false });
    await userDoors.inviteToTeam({
      firstName: "Dana",
      lastName: "Reyes",
      email: captain.email,
      phoneNumber: null,
      access: "ops",
      existing: true,
    });
    await sent();
    expect(await memberOf(captain.id)).toMatchObject({ status: "invited", canWithdraw: false });
    await expect(userDoors.withdrawTeamInvite(captain.id)).rejects.toThrow(
      "This invite can't be withdrawn"
    );
    expect(await loginExists(captain.id)).toBe(true);
    expect(await rolesOf(captain.id)).toEqual(["captain", "ops"]);
  });

  it("refuses a member who has signed in", async () => {
    asBoss();
    const active = await makeLogin({ roles: ["ops"] });
    await expect(userDoors.withdrawTeamInvite(active.id)).rejects.toThrow(
      "This invite can't be withdrawn"
    );
    expect(await loginExists(active.id)).toBe(true);
  });

  it("checks again under the delete's lock: a sign-in or a role since the door's check keeps the login", async () => {
    // The door's own check is skipped here, as if the change landed between it and the delete.
    const actor: StaffActor = { kind: "STAFF", userId: boss.id, roles: ["admin", "superadmin"] };
    const signedIn = await makeLogin({ roles: ["ops"], emailVerified: true });
    const captain = await makeLogin({ roles: ["ops", "captain"], emailVerified: false });
    for (const login of [signedIn, captain]) {
      await expect(
        runUseCase(deleteLogin, { userId: login.id, bareInviteOnly: true }, actor)
      ).rejects.toBeInstanceOf(ConflictError);
      expect(await loginExists(login.id)).toBe(true);
    }
    // A bare invite still goes.
    const bare = await makeLogin({ roles: ["ops"], emailVerified: false });
    await runUseCase(deleteLogin, { userId: bare.id, bareInviteOnly: true }, actor);
    expect(await loginExists(bare.id)).toBe(false);
  });
});
