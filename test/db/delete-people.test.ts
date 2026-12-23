import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import {
  brokers,
  commissions,
  customers,
  events,
  inquiries,
  messages,
  ownerAccountMembers,
  sessions,
  trips,
  users,
} from "@/database/schema";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { inTransaction } from "@/shared/lib/use-case";
import { accessAlertsAbout, alertsTo } from "./access-alerts";
import {
  makeBoat,
  makeBroker,
  houseOwnerAccountId,
  makeClient,
  makeLogin,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  outside,
  sessionOf,
  unique,
} from "./setup";

/**
 * Deleting people added by mistake (decision 10), through the doors on the
 * test branch, with the app's real Better Auth for a guest who signs up. Only
 * the staff session the doors check is a stand-in. A login is deleted in the
 * delete's own transaction, its sessions with it.
 * - A guest record goes only with nothing on it: trips or leads (hidden ones
 *   too), messages, an unsubscribe or a STOP, a yes to texts, an owner's team;
 *   a broker's client only for a super admin. Getting marketing email keeps
 *   nobody. Its own Activity goes with it, and one person.deleted line stays
 *   on whoever deleted it.
 * - A guest who signed up goes with their login and its sessions; a login
 *   with history apart from its guest record keeps both.
 * - A login goes with its empty broker record (a broker added by mistake,
 *   whose roles and rate were logged); a record with a commission (a
 *   cancelled one too) or a client keeps the login.
 * - Who: the team only, a guest record only with customer:delete (admins);
 *   a staff or broker login is a super admin's; never your own. A staff or
 *   broker login deleted with its guest record emails every super admin, as
 *   Delete on the login does; a guest's sends nothing.
 */

const request = vi.hoisted(() => ({
  user: null as SessionUser | null,
  /** Statements the signed-in person is treated as not holding (a staff role without them). */
  withheld: {} as Record<string, string[]>,
  headers: new Headers(),
  /** The account emails' sends, kept alive with waitUntil: awaited before reading the outbox. */
  sending: [] as Promise<unknown>[],
}));

vi.mock("@vercel/functions", () => ({
  waitUntil: (work: Promise<unknown>) => {
    request.sending.push(work);
  },
}));
// The person page is read once per request in Next; here every call is a new request.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));
vi.mock("next/headers", () => ({
  headers: async () => request.headers,
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  type Asked = Parameters<typeof rolesCan>[1];
  const me = () => {
    if (!request.user) throw new Denied("Not authenticated", 401);
    return request.user;
  };
  const allowed = (user: SessionUser, asked: Asked) =>
    rolesCan(user.roles, asked) &&
    !Object.entries(asked).some(([key, actions]) =>
      (actions as string[]).some((a) => request.withheld[key]?.includes(a))
    );
  return {
    assertCan: async (asked: Asked) => {
      const user = me();
      if (!allowed(user, asked)) throw new Denied();
      return user;
    },
    can: (user: SessionUser, asked: Asked) => allowed(user, asked),
  };
});

const { auth } = await import("@/shared/lib/auth/auth");
const customerDoors = await import("@/features/customers/customers.data");
const userDoors = await import("@/features/users/user.data");
const { userService } = await import("@/features/users/user.service");
const { getPersonPage } = await import("@/features/people/people.data");

let superAdmin: SessionUser;
/** The super admin's own address: their access alerts go there (test/db/access-alerts.ts). */
let superAdminEmail: string;
let admin: SessionUser;

const as = (who: SessionUser | null) => {
  request.user = who;
  request.withheld = {};
};

/** A guest who signs up and in with an emailed code, as the sign-in page does: a login, a session, their guest record. */
async function signedUpGuest(): Promise<{ userId: string; customerId: string; email: string }> {
  const email = `${unique("signup")}@kos.test`;
  await auth.api.sendVerificationOTP({ body: { email, type: "sign-in" } });
  await Promise.all(request.sending.splice(0));
  // The code email (it may go to the test inbox, so it's found by its words, not its address).
  const codeMail = outside.emails.at(-1)!;
  const code = codeMail.text.match(/\n\n(\d{6})\n\n/)![1];
  await auth.api.signInEmailOTP({ body: { email, otp: code } });
  await Promise.all(request.sending.splice(0));
  const [row] = await db
    .select({ userId: users.id, customerId: customers.id })
    .from(users)
    .innerJoin(customers, eq(customers.userId, users.id))
    .where(eq(users.email, email));
  return { ...row, email };
}

const customerRow = async (id: string) =>
  (await db.select({ id: customers.id }).from(customers).where(eq(customers.id, id)))[0] ?? null;
const loginRow = async (id: string) =>
  (await db.select({ id: users.id }).from(users).where(eq(users.id, id)))[0] ?? null;
const brokerRow = async (id: string) =>
  (await db.select({ id: brokers.id }).from(brokers).where(eq(brokers.id, id)))[0] ?? null;

/** The person.deleted lines naming this record (data.customerId, data.userId or data.brokerId). */
async function deletedLines(key: "customerId" | "userId" | "brokerId", id: string) {
  return db
    .select({
      subjectUserId: events.subjectUserId,
      actorUserId: events.actorUserId,
      summary: events.summary,
      data: events.data,
    })
    .from(events)
    .where(and(eq(events.type, EVENT_TYPES.PERSON_DELETED), sql`${events.data}->>${key} = ${id}`));
}

beforeAll(async () => {
  const founder = await makeLogin({ roles: ["admin", "superadmin"] });
  superAdmin = sessionOf(founder.id, ["admin", "superadmin"]);
  superAdminEmail = founder.email;
  admin = sessionOf((await makeStaff()).userId, ["admin"]);
  await Promise.all(request.sending.splice(0));
});

describe("Delete on a guest record", () => {
  it("an admin deletes a guest with nothing on it: the record and its Activity go, one line stays on the admin", async () => {
    const guest = await makeClient(null);
    await inTransaction((tx) =>
      tx.insert(events).values({
        customerId: guest.customerId,
        type: EVENT_TYPES.CUSTOMER_UPDATED,
        actorKind: "STAFF",
        actorUserId: admin.id,
        summary: "Phone changed",
      })
    );
    as(admin);
    await customerDoors.deleteGuest({ customerId: guest.customerId });

    expect(await customerRow(guest.customerId)).toBeNull();
    const left = await db
      .select({ id: events.id })
      .from(events)
      .where(eq(events.customerId, guest.customerId));
    expect(left).toEqual([]);
    const [line, ...more] = await deletedLines("customerId", guest.customerId);
    expect(more).toEqual([]);
    expect(line).toMatchObject({
      subjectUserId: admin.id,
      actorUserId: admin.id,
      summary: `Deleted ${guest.name}`,
      data: { kind: "guest", customerId: guest.customerId, userId: null, name: guest.name },
    });
    // The name only: no email or phone on the line.
    expect(JSON.stringify(line)).not.toContain(guest.email);
    expect(JSON.stringify(line)).not.toContain(guest.phone);
  });

  it("keeps a guest with a trip (a hidden one too), a closed lead, a message, an opt-out or a yes to texts", async () => {
    const staff = await makeStaff();
    const boat = await makeBoat();
    const { tripId, customerEmail } = await makeQuotedTrip(staff.actor, boat.boatId);
    await inTransaction((tx) =>
      tx
        .update(trips)
        .set({ hiddenUntilPaid: true, bookedVia: "INSTANT_BOOK" })
        .where(eq(trips.id, tripId))
    );
    const [withTrip] = await db
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.email, customerEmail));

    const lead = await makeClient(null);
    await inTransaction((tx) =>
      tx.insert(inquiries).values({
        customerId: lead.customerId,
        source: "PHONE",
        status: "CLOSED",
        closeReason: "NO_ANSWER",
        closedAt: new Date(),
      })
    );
    const mailed = await makeClient(null);
    await inTransaction((tx) =>
      tx.insert(messages).values({
        customerId: mailed.customerId,
        dedupeKey: unique("delete-people-message"),
        channel: "EMAIL",
        template: "guest.trip_details",
        toAddress: mailed.email,
        data: {},
        status: "SENT",
      })
    );
    const said = async (what: Partial<typeof customers.$inferInsert>) => {
      const { customerId } = await makeClient(null);
      await inTransaction((tx) =>
        tx.update(customers).set(what).where(eq(customers.id, customerId))
      );
      return customerId;
    };
    const unsubscribed = await said({ marketingUnsubscribedAt: new Date() });
    const stopped = await said({ smsOptedOutAt: new Date() });
    const agreedToTexts = await said({
      smsConsentAt: new Date(),
      smsConsentSource: "booking_form",
    });

    as(superAdmin);
    const cases: [string, string][] = [
      [withTrip.id, "They have trips or leads, so their record stays."],
      [lead.customerId, "They have trips or leads, so their record stays."],
      [mailed.customerId, "They've been sent emails or texts, so their record stays."],
      [unsubscribed, "They asked not to be emailed or texted, so their record stays."],
      [stopped, "They asked not to be emailed or texted, so their record stays."],
      [agreedToTexts, "They agreed to texts, so their record stays."],
    ];
    for (const [customerId, why] of cases) {
      await expect(customerDoors.deleteGuest({ customerId })).rejects.toThrow(why);
      expect(await customerRow(customerId)).not.toBeNull();
      expect(await deletedLines("customerId", customerId)).toEqual([]);
    }
  });

  it("deletes someone who only gets marketing email, a yes and a Resend contact on their record too", async () => {
    const guest = await makeClient(null);
    await inTransaction((tx) =>
      tx
        .update(customers)
        .set({
          source: "import:Boat show",
          marketingConsentAt: new Date(),
          marketingConsentSource: "import:Boat show",
          // Not a test address's, so this never calls Resend (forgetInResendFlow).
          resendContactId: unique("resend"),
        })
        .where(eq(customers.id, guest.customerId))
    );
    as(admin);
    await customerDoors.deleteGuest({ customerId: guest.customerId });
    expect(await customerRow(guest.customerId)).toBeNull();
    expect(await deletedLines("customerId", guest.customerId)).toHaveLength(1);
  });

  it("leaves a broker's client to a super admin", async () => {
    const broker = await makeBroker();
    const client = await makeClient(broker.brokerId);
    as(admin);
    await expect(customerDoors.deleteGuest({ customerId: client.customerId })).rejects.toThrow(
      `They're ${broker.name}'s client: a super admin can delete them.`
    );
    expect(await customerRow(client.customerId)).not.toBeNull();

    as(superAdmin);
    await customerDoors.deleteGuest({ customerId: client.customerId });
    expect(await customerRow(client.customerId)).toBeNull();
    // The broker and their record stay.
    expect(await brokerRow(broker.brokerId)).not.toBeNull();
  });

  it("refuses a broker, even for their own client", async () => {
    const broker = await makeBroker();
    const client = await makeClient(broker.brokerId);
    as(sessionOf(broker.userId, ["broker"]));
    await expect(customerDoors.deleteGuest({ customerId: client.customerId })).rejects.toThrow(
      "Only the KOS team can do that."
    );
    expect(await customerRow(client.customerId)).not.toBeNull();
  });

  it("deletes a guest who signed up together with their login and its sessions", async () => {
    const guest = await signedUpGuest();
    expect(
      await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, guest.userId))
    ).not.toEqual([]);
    // Alone, the login's link to the record is history; with the record, it goes too.
    expect(await userService.hasNoRecords(guest.userId)).toBe(false);
    expect(
      await userService.hasNoRecords(guest.userId, { apartFromCustomer: guest.customerId })
    ).toBe(true);

    as(admin);
    await customerDoors.deleteGuest({ customerId: guest.customerId });
    expect(await customerRow(guest.customerId)).toBeNull();
    expect(await loginRow(guest.userId)).toBeNull();
    expect(
      await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, guest.userId))
    ).toEqual([]);
    const [line] = await deletedLines("customerId", guest.customerId);
    expect(line).toMatchObject({
      subjectUserId: admin.id,
      data: { kind: "guest", userId: guest.userId },
    });
    // A guest's login: no access alert.
    expect(await accessAlertsAbout(guest.userId)).toEqual([]);
  });

  it("keeps a guest whose login did something on a trip, record and login both", async () => {
    const guest = await signedUpGuest();
    const staff = await makeStaff();
    const boat = await makeBoat();
    const { tripId } = await makeQuotedTrip(staff.actor, boat.boatId);
    await inTransaction((tx) =>
      tx.insert(events).values({
        tripId,
        type: EVENT_TYPES.NOTE_ADDED,
        actorKind: "GUEST",
        actorUserId: guest.userId,
        summary: "A note from the guest",
      })
    );
    as(admin);
    await expect(customerDoors.deleteGuest({ customerId: guest.customerId })).rejects.toThrow(
      "Their login has history: deactivate it instead."
    );
    expect(await customerRow(guest.customerId)).not.toBeNull();
    expect(await loginRow(guest.userId)).not.toBeNull();
  });

  it("leaves a guest whose login is a broker's to a super admin, who deletes the empty broker record too", async () => {
    const broker = await makeBroker();
    const own = await makeClient(null, { userId: broker.userId });
    as(admin);
    await expect(customerDoors.deleteGuest({ customerId: own.customerId })).rejects.toThrow(
      "Only a super admin can change a staff or broker login."
    );
    expect(await customerRow(own.customerId)).not.toBeNull();

    as(superAdmin);
    await customerDoors.deleteGuest({ customerId: own.customerId });
    expect(await customerRow(own.customerId)).toBeNull();
    expect(await loginRow(broker.userId)).toBeNull();
    expect(await brokerRow(broker.brokerId)).toBeNull();
    const [line] = await deletedLines("customerId", own.customerId);
    expect(line?.data).toMatchObject({ kind: "guest", brokerId: broker.brokerId });
    // A broker's login went with the record: every super admin hears, as Delete on the login.
    expect(await alertsTo(superAdminEmail, broker.userId)).toEqual([
      `Access change: ${broker.name}'s login deleted`,
    ]);
  });

  it("needs customer:delete: staff without it are refused, and the page offers no Delete", async () => {
    const guest = await makeClient(null);
    as(admin);
    request.withheld = { customer: ["delete"] };
    await expect(customerDoors.deleteGuest({ customerId: guest.customerId })).rejects.toThrow(
      "Only an admin can delete a guest."
    );
    expect(await customerRow(guest.customerId)).not.toBeNull();
    const result = await getPersonPage(guest.customerId);
    if (!("page" in result)) throw new Error("the person page redirected");
    expect(result.page.can.delete).toBe(false);

    as(admin);
    await customerDoors.deleteGuest({ customerId: guest.customerId });
    expect(await customerRow(guest.customerId)).toBeNull();
  });

  it("keeps a guest on an owner's team, and never deletes your own", async () => {
    const member = await makeLogin();
    const guest = await makeClient(null, { userId: member.id });
    const { ownerAccountId } = await makeOwner();
    await inTransaction((tx) =>
      tx.insert(ownerAccountMembers).values({ ownerAccountId, userId: member.id, role: "OWNER" })
    );
    as(admin);
    await expect(customerDoors.deleteGuest({ customerId: guest.customerId })).rejects.toThrow(
      "They're on an owner's team: remove them there first."
    );
    expect(await loginRow(member.id)).not.toBeNull();

    const mine = await makeClient(null, { userId: admin.id });
    await expect(customerDoors.deleteGuest({ customerId: mine.customerId })).rejects.toThrow(
      "You can't delete your own account here."
    );
    expect(await customerRow(mine.customerId)).not.toBeNull();
  });
});

describe("Delete on a login", () => {
  it("deletes a broker added by mistake (their roles and rate logged) with their empty broker record", async () => {
    const broker = await makeBroker({ rateBps: 1000 });
    await inTransaction((tx) =>
      tx.insert(events).values([
        {
          subjectUserId: broker.userId,
          type: EVENT_TYPES.ROLES_CHANGED,
          actorKind: "STAFF",
          actorUserId: superAdmin.id,
          summary: "Roles changed: added Broker",
        },
        {
          subjectUserId: broker.userId,
          type: EVENT_TYPES.BROKER_CHANGED,
          actorKind: "STAFF",
          actorUserId: superAdmin.id,
          summary: "Broker added at 10%",
          data: { brokerId: broker.brokerId },
        },
      ])
    );
    expect(await userService.hasNoRecords(broker.userId)).toBe(true);

    as(superAdmin);
    await userDoors.deleteUser(broker.userId);
    expect(await loginRow(broker.userId)).toBeNull();
    expect(await brokerRow(broker.brokerId)).toBeNull();
    const [line, ...more] = await deletedLines("userId", broker.userId);
    expect(more).toEqual([]);
    expect(line).toMatchObject({
      subjectUserId: superAdmin.id,
      summary: `Deleted ${broker.name}`,
      data: { kind: "login", userId: broker.userId, brokerId: broker.brokerId, name: broker.name },
    });
  });

  it("keeps a broker login whose record has a commission (a cancelled one too) or a client", async () => {
    const staff = await makeStaff();
    const boat = await makeBoat();
    const { tripId } = await makeQuotedTrip(staff.actor, boat.boatId);
    const earned = await makeBroker({ rateBps: 1000 });
    await inTransaction((tx) =>
      tx.insert(commissions).values({
        tripId,
        brokerId: earned.brokerId,
        role: "BROUGHT",
        rateBps: 1000,
        amountCents: 0,
        status: "CANCELLED",
      })
    );
    const withClient = await makeBroker();
    await makeClient(withClient.brokerId);

    as(superAdmin);
    for (const b of [earned, withClient]) {
      expect(await userService.hasNoRecords(b.userId)).toBe(false);
      await expect(userDoors.deleteUser(b.userId)).rejects.toThrow(
        "This person has trips or history, so they can't be deleted. Deactivate them instead."
      );
      expect(await loginRow(b.userId)).not.toBeNull();
      expect(await brokerRow(b.brokerId)).not.toBeNull();
    }
  });

  it("takes a login's guest record with it, by the guest record's rules", async () => {
    const login = await makeLogin();
    const guest = await makeClient(null, { userId: login.id });
    as(admin);
    await userDoors.deleteUser(login.id);
    expect(await loginRow(login.id)).toBeNull();
    expect(await customerRow(guest.customerId)).toBeNull();
    expect(await deletedLines("customerId", guest.customerId)).toHaveLength(1);

    const kept = await makeLogin();
    const listed = await makeClient(null, { userId: kept.id });
    await inTransaction((tx) =>
      tx
        .update(customers)
        .set({ marketingUnsubscribedAt: new Date() })
        .where(eq(customers.id, listed.customerId))
    );
    await expect(userDoors.deleteUser(kept.id)).rejects.toThrow(
      "They asked not to be emailed or texted, so their record stays."
    );
    expect(await loginRow(kept.id)).not.toBeNull();
  });
});

describe("the person page's Delete and Deactivate (can.delete, can.deactivateRecord)", () => {
  /** The page's can, for the viewer. */
  async function canOn(id: string, viewer: SessionUser) {
    as(viewer);
    const result = await getPersonPage(id);
    if (!("page" in result)) throw new Error(`${id} redirected to ${result.redirect}`);
    return {
      delete: result.page.can.delete,
      deleteBlockedBy: result.page.can.deleteBlockedBy,
      deactivateRecord: result.page.can.deactivateRecord,
    };
  }

  it("offers each Delete only where the door would let it through", async () => {
    // A guest record with no login: the team's.
    const guest = await makeClient(null);
    expect(await canOn(guest.customerId, admin)).toEqual({
      delete: true,
      deleteBlockedBy: null,
      deactivateRecord: false,
    });

    // A broker's client: a super admin's, which an admin is told in Delete's place.
    const broker = await makeBroker();
    const client = await makeClient(broker.brokerId);
    expect(await canOn(client.customerId, admin)).toMatchObject({
      delete: false,
      deleteBlockedBy: `They're ${broker.name}'s client: a super admin can delete them.`,
    });
    expect(await canOn(client.customerId, superAdmin)).toMatchObject({
      delete: true,
      deleteBlockedBy: null,
    });

    // A guest record with a login: with the login's own rules too; never your own.
    const login = await makeLogin();
    const withLogin = await makeClient(null, { userId: login.id });
    expect((await canOn(withLogin.customerId, admin)).delete).toBe(true);
    const me = sessionOf((await makeStaff()).userId, ["admin"]);
    const mine = await makeClient(null, { userId: me.id });
    expect((await canOn(mine.customerId, me)).delete).toBe(false);

    // A broker login with no guest record: a super admin's, with its empty record.
    expect((await canOn(broker.userId, admin)).delete).toBe(false);
    const empty = await makeBroker();
    expect((await canOn(empty.userId, superAdmin)).delete).toBe(true);
    // Not with a client on its record.
    expect((await canOn(broker.userId, superAdmin)).delete).toBe(false);
  });

  it("keeps a guest whose login has history apart from the record, for anyone", async () => {
    const actor = await makeLogin();
    const guest = await makeClient(null, { userId: actor.id });
    const staff = await makeStaff();
    const { tripId } = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId);
    await inTransaction((tx) =>
      tx.insert(events).values({
        tripId,
        type: EVENT_TYPES.NOTE_ADDED,
        actorKind: "GUEST",
        actorUserId: actor.id,
        summary: "A note from the guest",
      })
    );
    for (const viewer of [admin, superAdmin]) {
      expect(await canOn(guest.customerId, viewer)).toMatchObject({
        delete: false,
        deleteBlockedBy: null,
      });
    }
  });

  it("says an owner's team keeps someone, and lets a KOS fleet team member go", async () => {
    const { ownerAccountId } = await makeOwner();
    const join = (userId: string, owner: string) =>
      inTransaction((tx) =>
        tx.insert(ownerAccountMembers).values({ ownerAccountId: owner, userId, role: "OWNER" })
      );
    const onTeam = await makeLogin();
    const onTeamGuest = await makeClient(null, { userId: onTeam.id });
    await join(onTeam.id, ownerAccountId);
    const teamLogin = await makeLogin();
    await join(teamLogin.id, ownerAccountId);
    const blocked = {
      delete: false,
      deleteBlockedBy: "They're on an owner's team: remove them there first.",
    };
    expect(await canOn(onTeamGuest.customerId, admin)).toMatchObject(blocked);
    expect(await canOn(teamLogin.id, admin)).toMatchObject(blocked);

    const fleetMember = await makeLogin();
    const fleetGuest = await makeClient(null, { userId: fleetMember.id });
    await join(fleetMember.id, await houseOwnerAccountId());
    expect(await canOn(fleetGuest.customerId, admin)).toMatchObject({
      delete: true,
      deleteBlockedBy: null,
    });
    as(admin);
    await customerDoors.deleteGuest({ customerId: fleetGuest.customerId });
    expect(await loginRow(fleetMember.id)).toBeNull();
  });

  it("offers a broker record with no login Deactivate and Delete for a super admin only", async () => {
    const [record] = await inTransaction((tx) =>
      tx
        .insert(brokers)
        .values({ name: `Record ${unique("record")}`, isActive: true })
        .returning({ id: brokers.id })
    );
    expect(await canOn(record.id, admin)).toEqual({
      delete: false,
      deleteBlockedBy: null,
      deactivateRecord: false,
    });
    expect(await canOn(record.id, superAdmin)).toEqual({
      delete: true,
      deleteBlockedBy: null,
      deactivateRecord: true,
    });

    await makeClient(record.id);
    expect(await canOn(record.id, superAdmin)).toEqual({
      delete: false,
      deleteBlockedBy: null,
      deactivateRecord: true,
    });
  });

  it("lists a broker login's open trips for their Deactivate dialog", async () => {
    const broker = await makeBroker();
    const staff = await makeStaff();
    const boat = await makeBoat();
    const { tripId } = await makeQuotedTrip(staff.actor, boat.boatId);
    await inTransaction((tx) =>
      tx.update(trips).set({ staffUserId: broker.userId }).where(eq(trips.id, tripId))
    );
    as(superAdmin);
    const result = await getPersonPage(broker.userId);
    if (!("page" in result)) throw new Error("redirected");
    expect(result.page.brokerOpenTrips).toMatchObject({
      total: 1,
      trips: [{ tripId, customerName: "Test Guest" }],
    });
    // Anyone else's page has none.
    const other = await getPersonPage(staff.userId);
    if (!("page" in other)) throw new Error("redirected");
    expect(other.page.brokerOpenTrips).toBeNull();
  });
});
