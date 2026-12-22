import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/database/client";
import { brokers, commissions, users } from "@/database/schema";
import { loadBrokerPanel } from "@/features/commissions/queries/broker-panel.reads";
import { listTimeline } from "@/features/history/queries/events.reads";
import type { StaffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import { inTransaction } from "@/shared/lib/use-case";
import {
  assignToBroker,
  makeBoat,
  makeBroker,
  makeClient,
  makeQuotedTrip,
  makeStaff,
  paidCommissionToday,
  payInFull,
  refigure,
  sessionOf,
  tripRow,
  unique,
} from "./setup";

/**
 * The Broker panel on a broker's person page (loadBrokerPanel), the Zelle
 * write path, and Money > Commissions' Broker rates:
 * - Owed and paid this year are the same figures as Money > Commissions and
 *   the broker's own Earnings; the clients are theirs only.
 * - How it shows: an outside broker who signs in earns; a team record or an
 *   admin's says it doesn't; a former broker shows while something's owed;
 *   a record with no login gets none.
 * - A super admin sets the rate and Zelle (logged; Mark paid then carries
 *   the Zelle); an admin reads and is refused; a bad Zelle is a field error.
 * - Broker rates lists those who can earn, never the team's or an admin's,
 *   and a record with no login while Commissions says it's owed something.
 * - People > Brokers' Owed and Paid this year are the panel's.
 */

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));

vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied } = await import("@/shared/lib/errors");
  return {
    assertCan: async (request: Parameters<typeof rolesCan>[1]) => {
      if (!session.user) throw new AccessDenied("Not signed in", 401);
      if (!rolesCan(session.user.roles, request)) throw new AccessDenied();
      return session.user;
    },
    can: (user: SessionUser, request: Parameters<typeof rolesCan>[1]) =>
      rolesCan(user.roles, request),
  };
});

const { getBrokerRates, getCommissionsBoard, getMyEarnings } = await import(
  "@/features/commissions/commissions.data"
);
const { updateBrokerRecord } = await import("@/features/commissions/brokers.data");
const { listPeoplePage } = await import("@/features/people/people.data");

/** A trip assigned to the broker, paid in full by Zelle: booked, so it owes an estimate. */
async function bookedTrip(staff: StaffActor, brokerId: string): Promise<{ tripId: string }> {
  const trip = await makeQuotedTrip(staff, (await makeBoat()).boatId);
  await assignToBroker(trip.tripId, brokerId);
  await payInFull(staff, trip.tripId);
  return trip;
}

const superAdmin = async () => {
  const s = await makeStaff(["admin", "superadmin"]);
  return { ...s, session: sessionOf(s.userId, ["admin", "superadmin"]) };
};

describe("The Broker panel", () => {
  it("shows what Money > Commissions and their Earnings show, and only their clients", async () => {
    const founder = await superAdmin();
    const staff = await makeStaff();
    const broker = await makeBroker({ rateBps: 2000 });
    const other = await makeBroker({ rateBps: 1500 });
    const trip = await bookedTrip(staff.actor, broker.brokerId);
    await bookedTrip(staff.actor, other.brokerId);
    await paidCommissionToday(staff.actor, broker.brokerId, 7_500);
    const plain = await makeClient(broker.brokerId);
    await makeClient(other.brokerId);

    const panel = await loadBrokerPanel(
      db,
      { brokerId: broker.brokerId, userId: broker.userId },
      new Date()
    );
    expect(panel).toMatchObject({
      brokerId: broker.brokerId,
      show: "earns",
      rateBps: 2000,
      zelleContact: "3055550142",
      notEarning: null,
      clientCount: 2,
    });
    expect(panel.paidThisYearCents).toBe(7_500);
    expect(panel.owedCents).toBeGreaterThan(0);
    expect(panel.owedLine).toMatch(/estimate/);

    session.user = founder.session;
    const row = (await getCommissionsBoard()).brokers.find((b) => b.brokerId === broker.brokerId)!;
    expect(panel.totals).toEqual(row.totals);
    expect(panel.owedCents).toBe(row.totals.owedCents + row.totals.estimateCents);

    // People > Brokers says the same owed and paid this year.
    const listed = (await listPeoplePage({ pill: "broker", text: broker.name })).rows.find(
      (r) => r.brokerId === broker.brokerId
    );
    expect(listed?.brokerInfo).toMatchObject({
      owedCents: panel.owedCents,
      paidThisYearCents: panel.paidThisYearCents,
    });

    session.user = sessionOf(broker.userId, ["broker"]);
    const earnings = await getMyEarnings();
    expect(panel.totals).toEqual(earnings!.totals);
    expect(earnings!.broker.zelleContact).toBe("3055550142");

    // Their two clients, by name: the trip's guest with that trip, and one with none yet.
    const tripGuest = (await tripRow(trip.tripId))!.customerId;
    expect(panel.clients.map((c) => c.customerId).sort()).toEqual(
      [tripGuest, plain.customerId].sort()
    );
    expect(panel.clients.find((c) => c.customerId === tripGuest)).toMatchObject({
      trips: 1,
      trip: { tripId: trip.tripId },
    });
    expect(panel.clients.find((c) => c.customerId === plain.customerId)).toMatchObject({
      trips: 0,
      trip: null,
    });
  });

  it("says a team record or an admin's doesn't earn, and gives a record with no login none", async () => {
    const team = await makeBroker({ isTeam: true, rateBps: 1000 });
    expect(
      (await loadBrokerPanel(db, { brokerId: team.brokerId, userId: team.userId }, new Date())).show
    ).toBe("team");

    const adminBroker = await makeBroker({ rateBps: 1000 });
    await inTransaction((tx) =>
      tx.update(users).set({ role: "admin,broker" }).where(eq(users.id, adminBroker.userId))
    );
    expect(
      await loadBrokerPanel(
        db,
        { brokerId: adminBroker.brokerId, userId: adminBroker.userId },
        new Date()
      )
    ).toMatchObject({ show: "team", notEarning: "admin" });

    const [record] = await inTransaction((tx) =>
      tx
        .insert(brokers)
        .values({ name: `Coastline ${unique("agency")}` })
        .returning({ id: brokers.id })
    );
    expect(
      (await loadBrokerPanel(db, { brokerId: record.id, userId: null }, new Date())).show
    ).toBeNull();
  });

  it("keeps a former broker's panel while something's owed or was paid this year", async () => {
    const staff = await makeStaff();
    const owed = await makeBroker({ rateBps: 2000 });
    await bookedTrip(staff.actor, owed.brokerId);
    const empty = await makeBroker({ rateBps: 2000 });
    for (const b of [owed, empty]) {
      await inTransaction(async (tx) => {
        await tx.update(users).set({ role: "customer" }).where(eq(users.id, b.userId));
        await tx.update(brokers).set({ isActive: false }).where(eq(brokers.id, b.brokerId));
      });
    }
    expect(
      (await loadBrokerPanel(db, { brokerId: owed.brokerId, userId: owed.userId }, new Date())).show
    ).toBe("former");
    expect(
      (await loadBrokerPanel(db, { brokerId: empty.brokerId, userId: empty.userId }, new Date()))
        .show
    ).toBeNull();
  });
});

describe("A broker's rate and Zelle", () => {
  it("are a super admin's to set, logged, and Mark paid then has the Zelle", async () => {
    const founder = await superAdmin();
    const staff = await makeStaff();
    const broker = await makeBroker({ rateBps: 1000 });
    await bookedTrip(staff.actor, broker.brokerId);

    session.user = sessionOf(staff.userId, ["admin"]);
    await expect(
      updateBrokerRecord(broker.brokerId, { zelleContact: "pay@broker.test" })
    ).rejects.toBeInstanceOf(AccessDenied);
    await expect(
      updateBrokerRecord(broker.brokerId, { commissionPercent: "12" })
    ).rejects.toBeInstanceOf(AccessDenied);

    session.user = founder.session;
    await expect(
      updateBrokerRecord(broker.brokerId, { zelleContact: "12345" })
    ).rejects.toBeInstanceOf(InvalidFields);
    await updateBrokerRecord(broker.brokerId, {
      zelleContact: " Pay@Broker.Test ",
      commissionPercent: "12",
    });
    const [saved] = await db.select().from(brokers).where(eq(brokers.id, broker.brokerId));
    expect(saved).toMatchObject({ zelleContact: "pay@broker.test", defaultCommissionBps: 1200 });

    const [entry] = await listTimeline(db, { brokerId: broker.brokerId });
    expect(entry).toMatchObject({
      type: "broker.changed",
      summary: `Broker changed on ${broker.name}: rate 10% → 12%, Zelle changed`,
    });
    const row = (await getCommissionsBoard()).brokers.find((b) => b.brokerId === broker.brokerId)!;
    expect(row.zelleContact).toBe("pay@broker.test");
    expect(
      (await loadBrokerPanel(db, { brokerId: broker.brokerId, userId: broker.userId }, new Date()))
        .zelleContact
    ).toBe("pay@broker.test");
  });
});

describe("Broker rates", () => {
  it("lists the brokers who can earn, each opening their page, and never the team's or an admin's", async () => {
    const founder = await superAdmin();
    const earns = await makeBroker({ rateBps: 1000 });
    const team = await makeBroker({ isTeam: true, rateBps: 1000 });
    const adminBroker = await makeBroker({ rateBps: 1000 });
    await inTransaction((tx) =>
      tx.update(users).set({ role: "admin,broker" }).where(eq(users.id, adminBroker.userId))
    );
    const retired = await makeBroker({ rateBps: 1000, isActive: false });
    const [quiet] = await inTransaction((tx) =>
      tx
        .insert(brokers)
        .values({ name: `Quiet ${unique("agency")}` })
        .returning({ id: brokers.id })
    );

    session.user = sessionOf(founder.userId, ["admin"]);
    const { brokers: listed } = await getBrokerRates();
    const ids = listed.map((b) => b.brokerId);
    expect(listed.find((b) => b.brokerId === earns.brokerId)).toEqual({
      brokerId: earns.brokerId,
      name: earns.name,
      href: `/admin/directory/${earns.userId}`,
      rateBps: 1000,
      notEarning: null,
    });
    for (const id of [team.brokerId, adminBroker.brokerId, retired.brokerId, quiet.id]) {
      expect(ids).not.toContain(id);
    }

    // A record with no login is listed while it's owed something.
    const staff = await makeStaff();
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat()).boatId);
    await inTransaction((tx) =>
      tx.insert(commissions).values({
        tripId: trip.tripId,
        brokerId: quiet.id,
        role: "BROUGHT",
        rateBps: 1000,
        amountCents: 3_000,
        status: "OWED",
      })
    );
    await refigure(trip.tripId);
    expect((await getBrokerRates()).brokers.find((b) => b.brokerId === quiet.id)).toMatchObject({
      href: `/admin/directory/${quiet.id}`,
      notEarning: "no-login",
    });
  });
});
