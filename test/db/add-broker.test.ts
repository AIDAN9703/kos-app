import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { brokers, commissions, events, users } from "@/database/schema";
import { listClients } from "@/features/customers/queries/clients.reads";
import { addsClients } from "@/features/customers/use-cases/broker-clients";
import { recordRoleChange } from "@/features/users/use-cases";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { alertsTo, dropAccessAlerts } from "./access-alerts";
import {
  makeBoat,
  makeClient,
  makeLogin,
  makeQuotedTrip,
  makeStaff,
  outside,
  sessionOf,
  signInForReal,
  unique,
} from "./setup";

/**
 * Add person > Broker (addBroker), through the app's real Better Auth on the
 * test branch. Only the staff session the doors check is a stand-in; Better
 * Auth's own admin call (make the login with its role) checks a real super
 * admin's session cookie.
 * - One save makes a login with the broker role, an outside broker record
 *   at the rate typed, the roles and rate lines on the login, and the set-up
 *   email "as a broker"; they add clients at once.
 * - An earlier broker record with no login and that email is theirs now:
 *   the same id, active again, named as the login, at the new rate, its
 *   commissions kept. A team record, or a record with a login, never is.
 * - An email that's a login's already (a guest, an admin, a broker, a
 *   deactivated one, one not confirmed) is refused: no login, record or
 *   email is made.
 * - Turning on Broker on someone's Access takes over an earlier record by
 *   email the same way, only once their email is confirmed: someone who
 *   signed up with an old broker's address isn't handed their clients.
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

const { addBroker, EmailHasLogin } = await import("@/features/commissions/brokers.data");

let superAdmin: SessionUser;
/** That super admin's own address, where the access alerts go. */
let superAdminEmail: string;

/**
 * Every account email sent so far, once its sends have finished: not the
 * super admins' access alerts (alertsTo reads those).
 */
async function sent() {
  await Promise.all(request.sending.splice(0));
  await dropAccessAlerts();
  return outside.emails;
}

const newEmail = () => `${unique("broker")}@kos.test`;
const add = (email: string, commissionPercent = "10") =>
  addBroker({ firstName: "Dana", lastName: "Reyes", email, phoneNumber: null, commissionPercent });

async function loginByEmail(email: string) {
  const [row] = await db.select().from(users).where(eq(users.email, email));
  return row ?? null;
}

async function recordOf(brokerId: string) {
  const [row] = await db.select().from(brokers).where(eq(brokers.id, brokerId));
  return row;
}

/** A broker record with no login. */
async function loginlessRecord(o: {
  email: string;
  isTeam?: boolean;
  isActive?: boolean;
  rateBps?: number | null;
  phone?: string | null;
}): Promise<string> {
  const [row] = await inTransaction((tx) =>
    tx
      .insert(brokers)
      .values({
        name: `Coastline ${unique("agency")}`,
        email: o.email,
        phone: o.phone ?? null,
        isTeam: o.isTeam ?? false,
        isActive: o.isActive ?? true,
        defaultCommissionBps: o.rateBps ?? null,
        notes: "Hotel desk",
      })
      .returning({ id: brokers.id })
  );
  return row.id;
}

beforeAll(async () => {
  // A super admin, signed in for real: Better Auth checks this cookie on its admin calls.
  const admin = await makeLogin({ roles: ["admin", "superadmin"], password: true });
  request.headers = await signInForReal(admin.email);
  superAdmin = sessionOf(admin.id, ["admin", "superadmin"]);
  superAdminEmail = admin.email;
  request.user = superAdmin;
  await sent();
  outside.emails.length = 0;
});

describe("Add person > Broker", () => {
  it("makes a broker login, an outside record at the rate, its log lines and the set-up email", async () => {
    const email = newEmail();
    const added = await add(email, "12.5");
    expect(added).toMatchObject({ reused: false, emailed: true, accessIncomplete: false });

    const login = await loginByEmail(email);
    expect(login).toMatchObject({
      id: added.userId,
      role: "broker",
      firstName: "Dana",
      lastName: "Reyes",
    });
    expect(await recordOf(added.brokerId!)).toMatchObject({
      userId: added.userId,
      isTeam: false,
      isActive: true,
      defaultCommissionBps: 1250,
      email,
    });

    const logged = await db
      .select({ type: events.type, summary: events.summary, data: events.data })
      .from(events)
      .where(eq(events.subjectUserId, added.userId));
    expect(logged).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: EVENT_TYPES.ROLES_CHANGED,
          summary: "Roles changed: added Broker",
        }),
        {
          type: EVENT_TYPES.BROKER_CHANGED,
          summary: "Broker added at 12.5%",
          data: { brokerId: added.brokerId },
        },
      ])
    );
    expect(logged).toHaveLength(2);

    const [mail, ...more] = await sent();
    expect(more).toEqual([]);
    expect(mail.subject).toBe("You've been added to KOS Yachts");
    expect(mail.text).toContain("You've been added to KOS Yachts as a broker.");
    outside.emails.length = 0;
    // Every super admin heard who was added as a broker.
    expect(await alertsTo(superAdminEmail, added.userId)).toEqual([
      "Access change: Dana Reyes invited as Broker",
    ]);

    // They add clients straight away.
    expect(await addsClients(db, { kind: "STAFF", userId: added.userId, roles: ["broker"] })).toBe(
      true
    );
  });

  it("takes over an earlier record with no login and that email: active again, at the new rate, commissions kept", async () => {
    const email = newEmail();
    const earlier = await loginlessRecord({
      email: email.toUpperCase(),
      isActive: false,
      rateBps: 800,
      phone: "+13055550142",
    });
    const was = await recordOf(earlier);
    const staff = await makeStaff();
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId);
    await inTransaction((tx) =>
      tx.insert(commissions).values({
        tripId: trip.tripId,
        brokerId: earlier,
        role: "BROUGHT",
        rateBps: 800,
        amountCents: 4_000,
        status: "CANCELLED",
      })
    );

    const added = await add(email, "10");
    expect(added).toMatchObject({ brokerId: earlier, reused: true, emailed: true });
    expect(await recordOf(earlier)).toMatchObject({
      userId: added.userId,
      isActive: true,
      isTeam: false,
      name: "Dana Reyes",
      email,
      // Add person had no phone: the record's stays.
      phone: "+13055550142",
      defaultCommissionBps: 1000,
      notes: "Hotel desk",
    });
    expect(
      await db.select().from(commissions).where(eq(commissions.brokerId, earlier))
    ).toHaveLength(1);
    expect(await db.select().from(brokers).where(eq(brokers.userId, added.userId))).toHaveLength(1);
    const [rate, ...more] = await db
      .select({ summary: events.summary, before: events.before, after: events.after })
      .from(events)
      .where(
        and(eq(events.subjectUserId, added.userId), eq(events.type, EVENT_TYPES.BROKER_CHANGED))
      );
    expect(more).toEqual([]);
    // What taking it over changed on it: active again, the login's name and email, the rate.
    expect(rate).toEqual({
      summary: "Broker added at 10%, with their earlier broker record (rate was 8%)",
      before: { isActive: false, defaultCommissionBps: 800, name: was.name, email: was.email },
      after: { isActive: true, defaultCommissionBps: 1000, name: "Dana Reyes", email },
    });
    await sent();
    outside.emails.length = 0;
  });

  it("never takes over a team record or one with a login", async () => {
    const email = newEmail();
    const team = await loginlessRecord({ email, isTeam: true });
    const added = await add(email);
    expect(added.reused).toBe(false);
    expect(added.brokerId).not.toBe(team);
    expect(await recordOf(team)).toMatchObject({ userId: null, isTeam: true });

    // A record someone else's login holds, with this email on it, stays theirs.
    const again = newEmail();
    const other = await loginlessRecord({ email: again });
    const someone = await makeLogin({ roles: ["broker"] });
    await inTransaction((tx) =>
      tx.update(brokers).set({ userId: someone.id }).where(eq(brokers.id, other))
    );
    await expect(add(again)).resolves.toMatchObject({ reused: false });
    expect(await recordOf(other)).toMatchObject({ userId: someone.id });
    await sent();
    outside.emails.length = 0;
  });

  it("refuses an email that's already a login's, makes nothing and points to their page", async () => {
    const cases: [Role[], { banned?: boolean; emailVerified?: boolean }, string][] = [
      [
        ["customer"],
        {},
        "They already have a login: open their page and turn on Broker in Access.",
      ],
      [
        ["customer"],
        { emailVerified: false },
        "They already have a login, but haven't confirmed its email: once they've signed in, open their page and turn on Broker in Access.",
      ],
      [["admin"], {}, "That's a KOS team login, and admins don't earn commission."],
      [["broker"], {}, "They're already a broker: open their page."],
      [
        ["customer"],
        { banned: true },
        "They already have a login, and it's deactivated: open their page, reactivate it, then turn on Broker in Access.",
      ],
    ];
    for (const [roles, o, message] of cases) {
      const login = await makeLogin({ roles, ...o });
      const refused = await add(login.email.toUpperCase()).catch((e: unknown) => e);
      expect(refused).toBeInstanceOf(EmailHasLogin);
      expect(refused).toMatchObject({ personId: login.id, fieldErrors: { email: [message] } });
      expect(await db.select().from(users).where(eq(users.email, login.email))).toHaveLength(1);
      expect(await db.select().from(brokers).where(eq(brokers.userId, login.id))).toEqual([]);
    }
    expect(await sent()).toEqual([]);
  });

  it("is a super admin's: an admin is refused and nothing is made", async () => {
    const admin = await makeStaff(["admin"]);
    request.user = sessionOf(admin.userId, ["admin"]);
    const email = newEmail();
    try {
      await expect(add(email)).rejects.toThrow();
    } finally {
      request.user = superAdmin;
    }
    expect(await loginByEmail(email)).toBeNull();
    expect(await sent()).toEqual([]);
  });
});

describe("Broker on someone's Access", () => {
  it("takes over an earlier record with no login and their email", async () => {
    const guest = await makeLogin();
    const earlier = await loginlessRecord({ email: guest.email, rateBps: 900 });
    await inTransaction((tx) =>
      tx.update(users).set({ role: "broker" }).where(eq(users.id, guest.id))
    );
    await runUseCase(
      recordRoleChange,
      { userId: guest.id, before: ["customer"], after: ["broker"] },
      { kind: "STAFF", userId: superAdmin.id, roles: ["admin", "superadmin"] }
    );
    expect(await recordOf(earlier)).toMatchObject({
      userId: guest.id,
      isActive: true,
      defaultCommissionBps: 900,
    });
  });

  it("takes over none while their email isn't confirmed: the earlier record and its clients stay apart", async () => {
    const signedUp = await makeLogin({ emailVerified: false });
    const earlier = await loginlessRecord({ email: signedUp.email, rateBps: 900 });
    const client = await makeClient(earlier);
    await inTransaction((tx) =>
      tx.update(users).set({ role: "broker" }).where(eq(users.id, signedUp.id))
    );
    await runUseCase(
      recordRoleChange,
      { userId: signedUp.id, before: ["customer"], after: ["broker"] },
      { kind: "STAFF", userId: superAdmin.id, roles: ["admin", "superadmin"] }
    );
    expect(await recordOf(earlier)).toMatchObject({ userId: null, defaultCommissionBps: 900 });
    const [own] = await db.select().from(brokers).where(eq(brokers.userId, signedUp.id));
    expect(own).toMatchObject({ isTeam: false, defaultCommissionBps: null });
    expect(own.id).not.toBe(earlier);
    // Their clients are the new record's only: none.
    expect((await listClients(db, signedUp.id)).map((c) => c.id)).not.toContain(client.customerId);
  });
});
