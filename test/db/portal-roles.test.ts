import { describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { brokers, users } from "@/database/schema";
import { listBrokers, loginIsAdmin } from "@/features/commissions/queries/brokers.reads";
import { activeAdminEmails } from "@/features/jobs/queries/jobs.reads";
import { brokerOnlyAddresses } from "@/features/messaging/queries/messages.reads";
import { brokerAssignees, getAssigneeFacts } from "@/features/pipeline/queries/assignee.reads";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { inTransaction } from "@/shared/lib/use-case";
import { makeBoat, makeBroker, makeStaff, sessionOf, unique } from "./setup";

/**
 * The admin portal by permission (staff roles spec, "The admin door by
 * permission"): who is staff, who a trip can be given to and who "every
 * admin" is now come from the role table (PORTAL_ROLES for portal:admin,
 * TRIP_CLAIM_ROLES for trip:claim), never from role names written into a
 * query. Admins and super admins are both lists today, so every read and
 * door here answers as it did when it asked for "admin":
 * - getTripTakers and the assign picker offer admins and super admins, not a
 *   broker, a captain, a guest or a deactivated admin.
 * - "Every admin" (activeAdminEmails) is the active admins and super admins.
 * - An admin is never a broker who earns: getAssigneeFacts gives them no
 *   broker record and lets them take work, brokerAssignees and listBrokers
 *   don't tag them a broker, loginIsAdmin says so, and a chat nudge to them
 *   is the team's (brokerOnlyAddresses), even with Broker on their login.
 * - The Calendar still opens boats for an admin and a super admin.
 * Written against the fixtures in ./setup and not yet run (npm run test:db).
 */

const request = vi.hoisted(() => ({ user: null as SessionUser | null }));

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
  };
});
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));
// Each read here is its own request: React's per-request cache would hand back the first one.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));

const { userService } = await import("@/features/users/user.service");
const { getAssignChoices } = await import("@/features/trips/trips-board.data");
const { getFleetCalendar } = await import("@/features/availability/fleet-calendar.data");

const FOUNDER: Role[] = ["admin", "superadmin"];

/** A login with these roles and no broker record (makeStaff's, for any roles). */
async function login(roles: Role[], o: { banned?: boolean } = {}) {
  const name = unique("portal");
  const email = `${name}@kos.test`;
  const [row] = await inTransaction((tx) =>
    tx
      .insert(users)
      .values({
        email,
        name: `Login ${name}`,
        role: roles.join(","),
        emailVerified: true,
        banned: o.banned ?? false,
      })
      .returning({ id: users.id })
  );
  return { userId: row.id, email };
}

/** Gives the login an outside broker record (not a team one), as an admin who once brokered has. */
async function outsideRecord(who: { userId: string; email: string }) {
  await inTransaction((tx) =>
    tx
      .insert(brokers)
      .values({ userId: who.userId, name: `Record ${who.email}`, email: who.email, isTeam: false })
  );
}

/** Everyone a test needs: an admin, a super admin, a broker, a captain, a guest, a deactivated admin. */
async function cast() {
  const admin = await makeStaff(["admin"]);
  const founder = await makeStaff(FOUNDER);
  const broker = await makeBroker();
  const captain = await login(["captain"]);
  const guest = await login(["customer"]);
  const gone = await login(["admin"], { banned: true });
  return { admin, founder, broker, captain, guest, gone };
}

describe("who a trip can be given to (trip:claim)", () => {
  it("is the active admins and super admins, for getTripTakers and the assign picker", async () => {
    const w = await cast();
    const takers = (await userService.getTripTakers()).map((u) => u.id);
    expect(takers).toContain(w.admin.userId);
    expect(takers).toContain(w.founder.userId);
    for (const [who, id] of Object.entries({
      broker: w.broker.userId,
      captain: w.captain.userId,
      guest: w.guest.userId,
      deactivated: w.gone.userId,
    })) {
      expect(takers, who).not.toContain(id);
    }

    for (const roles of [["admin"], FOUNDER] as Role[][]) {
      request.user = sessionOf(w.admin.userId, roles);
      const offered = (await getAssignChoices()).admins.map((a) => a.userId);
      expect(offered, roles.join(",")).toEqual(
        expect.arrayContaining([w.admin.userId, w.founder.userId])
      );
      expect(offered, roles.join(",")).not.toContain(w.broker.userId);
      expect(offered, roles.join(",")).not.toContain(w.gone.userId);
    }
  });

  it("lets an admin and a super admin take work, and nobody else", async () => {
    const w = await cast();
    expect(await getAssigneeFacts(db, w.admin.userId)).toMatchObject({
      takesWork: true,
      brokerId: null,
    });
    expect(await getAssigneeFacts(db, w.founder.userId)).toMatchObject({
      takesWork: true,
      brokerId: null,
    });
    expect(await getAssigneeFacts(db, w.broker.userId)).toMatchObject({
      takesWork: false,
      brokerId: w.broker.brokerId,
    });
    for (const id of [w.captain.userId, w.guest.userId, w.gone.userId]) {
      expect((await getAssigneeFacts(db, id))?.takesWork, id).toBe(false);
    }
  });

  it("emails every active admin and super admin as 'every admin', each once, lowercased", async () => {
    const w = await cast();
    const everyAdmin = await activeAdminEmails(db);
    expect(everyAdmin).toEqual(
      expect.arrayContaining([w.admin.email.toLowerCase(), w.founder.email.toLowerCase()])
    );
    for (const email of [w.broker.email, w.captain.email, w.guest.email, w.gone.email]) {
      expect(everyAdmin, email).not.toContain(email.toLowerCase());
    }
  });
});

describe("staff (portal:admin) are never brokers who earn", () => {
  it("holds for an admin with an outside broker record and Broker on the login", async () => {
    const w = await cast();
    // An admin whose login also says Broker, with an outside (not team) record: still the team's.
    const both = await login(["admin", "broker"]);
    await outsideRecord(both);
    await outsideRecord(w.founder);

    expect(await getAssigneeFacts(db, both.userId)).toMatchObject({
      takesWork: true,
      brokerId: null,
    });
    expect(await getAssigneeFacts(db, w.founder.userId)).toMatchObject({ brokerId: null });

    const tagged = await brokerAssignees(db, [both.userId, w.founder.userId, w.broker.userId]);
    expect([...tagged]).toEqual([w.broker.userId]);

    const listed = await listBrokers(db);
    const mine = (userId: string) => listed.find((b) => b.userId === userId);
    expect(mine(both.userId)?.loginIsAdmin).toBe(true);
    expect(mine(w.founder.userId)?.loginIsAdmin).toBe(true);
    expect(mine(w.broker.userId)?.loginIsAdmin).toBe(false);

    expect(await loginIsAdmin(db, w.admin.userId)).toBe(true);
    expect(await loginIsAdmin(db, w.founder.userId)).toBe(true);
    expect(await loginIsAdmin(db, both.userId)).toBe(true);
    expect(await loginIsAdmin(db, w.broker.userId)).toBe(false);
    expect(await loginIsAdmin(db, w.captain.userId)).toBe(false);
  });

  it("sends a chat nudge to a staff login as the team's, a broker's as a broker's", async () => {
    const w = await cast();
    const both = await login(["admin", "broker"]);
    const addresses = [
      w.admin.email,
      w.founder.email,
      both.email,
      w.broker.email,
      w.guest.email,
    ].map((e) => e.toLowerCase());
    expect([...(await brokerOnlyAddresses(db, addresses))]).toEqual([w.broker.email.toLowerCase()]);
  });
});

describe("the Calendar for staff", () => {
  it("opens boats for an admin and a super admin in the admin portal, never in the broker portal", async () => {
    const w = await cast();
    const { boatId } = await makeBoat();
    for (const roles of [["admin"], FOUNDER, ["admin", "broker"]] as Role[][]) {
      request.user = sessionOf(w.admin.userId, roles);
      const admin = await getFleetCalendar({ range: "14", boatIds: [boatId] }, "admin");
      expect(admin.opensBoats, roles.join(",")).toBe(true);
      const broker = await getFleetCalendar({ range: "14", boatIds: [boatId] }, "broker");
      expect(broker.opensBoats, roles.join(",")).toBe(false);
    }
    request.user = sessionOf(w.broker.userId, ["broker"]);
    expect((await getFleetCalendar({ range: "14", boatIds: [boatId] }, "admin")).opensBoats).toBe(
      false
    );
  });
});
