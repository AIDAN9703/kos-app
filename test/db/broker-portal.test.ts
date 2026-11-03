import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { brokers, busyTimes, trips, users } from "@/database/schema";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { reserveWithoutPayment } from "@/features/trips/use-cases/reserve-without-payment";
import type { StaffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { localDate } from "@/shared/domain/local-time";
import { AccessDenied } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { makeBoat, makeOwner, makeStaff, tripWindow, unique } from "./setup";

/**
 * The broker portal (PORTALS 5.1): what a broker can and can't see.
 * - Calendar: the whole fleet, but guests' names and links only on their own
 *   and the unassigned trips; no block notes; owners' names (and the owner
 *   filter) only for team brokers.
 * - Search: their own and the unassigned trips, under /brokers.
 * - Earnings: every trip they brought, opening only the ones they may open.
 * - Trips: no KOS keeps; and the admin's money, commissions and owner pay
 *   doors refuse them.
 * - An admin who is also a broker, in /brokers: a broker's Trips, trip page
 *   and Free boats (staff-portal.ts), while /admin keeps what their roles allow.
 */

const NY = "America/New_York"; // the fixtures' boats are in Miami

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
    can: (user: SessionUser, request: Parameters<typeof rolesCan>[1]) => rolesCan(user.roles, request),
  };
});

const { getFleetCalendar } = await import("@/features/availability/fleet-calendar.data");
const { searchAdmin, searchBroker } = await import("@/features/admin/admin-search.data");
const { getCommissionsBoard, getCommissionsOwedCents, getMyEarnings } = await import(
  "@/features/commissions/commissions.data"
);
const { getMoneyToCollect, getMoneyToPay } = await import("@/features/money/money.data");
const { getOwnerPayouts } = await import("@/features/owner-payouts/owner-payouts.data");
const { getPipeline } = await import("@/features/pipeline/pipeline.data");
const { getTripPage } = await import("@/features/trips/trip.data");
const { findFreeBoats } = await import("@/features/availability/free-boats.data");

function sessionOf(id: string, roles: SessionUser["roles"]): SessionUser {
  return {
    id,
    email: `${id}@kos.test`,
    name: "Someone",
    firstName: null,
    lastName: null,
    profileImage: null,
    phoneNumber: null,
    phoneVerified: false,
    emailVerified: true,
    roles,
    isAdmin: roles.includes("admin"),
    isSuperAdmin: roles.includes("superadmin"),
    isBroker: roles.includes("broker"),
    isOwner: false,
    isCaptain: false,
    isCrew: false,
  };
}

/** A broker login and its broker record. */
async function makeBroker(isTeam: boolean): Promise<{ userId: string; brokerId: string; actor: StaffActor }> {
  const name = unique("broker");
  return inTransaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({ email: `${name}@kos.test`, username: name, name: `Broker ${name}`, role: "broker", emailVerified: true })
      .returning({ id: users.id });
    const [broker] = await tx
      .insert(brokers)
      .values({ userId: user.id, name: `Broker ${name}`, isTeam, defaultCommissionBps: 2000, zelleContact: "3055550142" })
      .returning({ id: brokers.id });
    return { userId: user.id, brokerId: broker.id, actor: { kind: "STAFF", userId: user.id, roles: ["broker"] } };
  });
}

/** A trip on a KOS fleet boat, quoted with no message sent, by `actor` (who is then Assigned). */
async function tripBy(
  actor: StaffActor,
  boatId: string,
  days: number,
  o: { broughtByBrokerId?: string } = {}
): Promise<{ tripId: string; guest: string; number: number }> {
  const guest = `Guest ${unique("bp")}`;
  const made = await runUseCase(
    createTrip,
    {
      customer: { name: guest, email: `${unique("customer")}@guests.test`, source: "staff" },
      boats: [{ boatId, ...tripWindow(days), guestCount: 6 }],
      channel: "PHONE",
      broughtByBrokerId: o.broughtByBrokerId,
      send: { email: false, sms: false },
    },
    actor
  );
  return { tripId: made.tripId, guest, number: made.number };
}

async function unassign(tripId: string): Promise<void> {
  await inTransaction((tx) => tx.update(trips).set({ staffUserId: null }).where(eq(trips.id, tripId)));
}

/** One boat with a broker's trip, an admin's, an unassigned one and an owner's block, on four days. */
async function fleetWeek() {
  const admin = await makeStaff();
  const outsider = await makeBroker(false);
  const team = await makeBroker(true);
  const { ownerAccountId } = await makeOwner();
  await makeBoat({ ownerAccountId }); // so the owner is on the owner filter
  const boat = await makeBoat();
  const mine = await tripBy(outsider.actor, boat.boatId, 40);
  const theirs = await tripBy(admin.actor, boat.boatId, 41);
  const free = await tripBy(admin.actor, boat.boatId, 42);
  await unassign(free.tripId);
  const block = tripWindow(43, 6);
  await inTransaction((tx) =>
    tx.insert(busyTimes).values({
      boatId: boat.boatId,
      kind: "OWNER_USE",
      startsAt: block.startsAt,
      endsAt: block.endsAt,
      busyUntil: block.endsAt,
      note: "Owner's family weekend",
    })
  );
  return { admin, outsider, team, ownerAccountId, boat, mine, theirs, free, from: localDate(tripWindow(40).startsAt, NY) };
}

describe("The broker's Calendar", () => {
  it("shows an outside broker the whole boat, but only their own and the unassigned trips' guests", async () => {
    const w = await fleetWeek();
    session.user = sessionOf(w.outsider.userId, ["broker"]);
    const vm = await getFleetCalendar({ from: w.from, range: "14", boatIds: [w.boat.boatId] });

    expect(vm.tripsBase).toBe("/brokers/trips");
    expect(vm.opensBoats).toBe(false);
    expect(vm.canBlock).toBe(false);
    expect(vm.owners).toEqual([]); // no owners' names for an outside broker
    const items = vm.rows.find((r) => r.boatId === w.boat.boatId)?.items ?? [];
    const byTrip = (id: string) => items.find((i) => i.tripId === id);

    expect(byTrip(w.mine.tripId)?.guestName).toBe(w.mine.guest);
    expect(byTrip(w.free.tripId)?.guestName).toBe(w.free.guest);
    expect(byTrip(w.theirs.tripId)).toBeUndefined();
    const hidden = items.filter((i) => i.notYours);
    expect(hidden).toHaveLength(1);
    expect(hidden[0]).toMatchObject({ tripId: null, tripRef: null, guestName: null });
    expect(JSON.stringify(vm)).not.toContain(w.theirs.guest);

    const block = items.find((i) => i.kind === "block");
    expect(block?.busyKind).toBe("OWNER_USE");
    expect(block?.note).toBeNull();
  });

  it("ignores an outside broker's owner filter, and applies a team broker's, with names", async () => {
    const w = await fleetWeek();
    const { ownerAccountId: elsewhere } = await makeOwner();
    const input = { from: w.from, range: "14", boatIds: [w.boat.boatId], ownerAccountId: elsewhere };

    session.user = sessionOf(w.outsider.userId, ["broker"]);
    expect((await getFleetCalendar(input)).rows.map((r) => r.boatId)).toEqual([w.boat.boatId]);

    session.user = sessionOf(w.team.userId, ["broker"]);
    const team = await getFleetCalendar(input);
    expect(team.rows.map((r) => r.boatId)).not.toContain(w.boat.boatId);
    expect(team.owners.some((o) => o.id === w.ownerAccountId)).toBe(true);
    // A team broker still sees only their own and the unassigned trips' guests.
    const all = await getFleetCalendar({ from: w.from, range: "14", boatIds: [w.boat.boatId] });
    expect(JSON.stringify(all)).not.toContain(w.theirs.guest);
  });

  it("shows an admin everything, opening under /admin", async () => {
    const w = await fleetWeek();
    session.user = sessionOf(w.admin.userId, ["admin"]);
    const vm = await getFleetCalendar({ from: w.from, range: "14", boatIds: [w.boat.boatId] });
    expect(vm.tripsBase).toBe("/admin/trips");
    expect(vm.opensBoats).toBe(true);
    const items = vm.rows[0]?.items ?? [];
    expect(items.find((i) => i.tripId === w.theirs.tripId)?.guestName).toBe(w.theirs.guest);
    expect(items.find((i) => i.kind === "block")?.note).toBe("Owner's family weekend");
    expect(items.some((i) => i.notYours)).toBe(false);
  });

  it("is closed to a guest", async () => {
    const w = await fleetWeek();
    session.user = sessionOf(w.admin.userId, ["customer"]);
    await expect(getFleetCalendar({ from: w.from })).rejects.toBeInstanceOf(AccessDenied);
  });
});

describe("The broker's search", () => {
  it("finds their own and the unassigned trips, under /brokers, and nobody else's", async () => {
    const w = await fleetWeek();
    session.user = sessionOf(w.outsider.userId, ["broker"]);

    expect(await searchBroker(w.mine.guest)).toEqual([
      expect.objectContaining({ kind: "trip", id: w.mine.tripId, url: `/brokers/trips/${w.mine.tripId}` }),
    ]);
    expect((await searchBroker(w.free.guest)).map((h) => h.id)).toEqual([w.free.tripId]);
    expect(await searchBroker(w.theirs.guest)).toEqual([]);
    expect(await searchBroker(String(w.theirs.number))).not.toContainEqual(
      expect.objectContaining({ id: w.theirs.tripId })
    );
    await expect(searchAdmin(w.theirs.guest)).rejects.toBeInstanceOf(AccessDenied);
  });
});

describe("The broker's Earnings", () => {
  it("lists every trip they brought, and opens only the ones they may", async () => {
    const admin = await makeStaff();
    const broker = await makeBroker(false);
    const boat = await makeBoat();
    const own = await tripBy(broker.actor, boat.boatId, 50, { broughtByBrokerId: broker.brokerId });
    const adminWorks = await tripBy(admin.actor, boat.boatId, 51, { broughtByBrokerId: broker.brokerId });
    for (const t of [own, adminWorks]) {
      await runUseCase(reserveWithoutPayment, { tripId: t.tripId, reason: "Pays on the day" }, admin.actor);
    }

    session.user = sessionOf(broker.userId, ["broker"]);
    const earnings = await getMyEarnings();
    expect(earnings?.lines.map((l) => l.tripId).sort()).toEqual([own.tripId, adminWorks.tripId].sort());
    expect(earnings?.lines.every((l) => l.state === "ESTIMATE")).toBe(true);
    expect(earnings?.opensTripIds).toEqual([own.tripId]);
  });
});

describe("What a broker can't reach", () => {
  it("has no KOS keeps on Trips, and only their own and the unassigned rows", async () => {
    const w = await fleetWeek();
    session.user = sessionOf(w.outsider.userId, ["broker"]);
    const mine = await getPipeline({ search: w.mine.guest }, "broker");
    expect(mine.showKosKeeps).toBe(false);
    expect(mine.rows.map((r) => r.id)).toEqual([w.mine.tripId]);
    expect(mine.rows.every((r) => r.kosKeepsCents === null && r.href.startsWith("/brokers/"))).toBe(true);
    expect((await getPipeline({ search: w.theirs.guest }, "broker")).rows).toEqual([]);
  });

  it("is refused the admin's money, commissions and owner pay", async () => {
    const broker = await makeBroker(true);
    const { ownerAccountId } = await makeOwner();
    session.user = sessionOf(broker.userId, ["broker"]);
    await expect(getMoneyToCollect()).rejects.toBeInstanceOf(AccessDenied);
    await expect(getMoneyToPay()).rejects.toBeInstanceOf(AccessDenied);
    await expect(getCommissionsBoard({})).rejects.toBeInstanceOf(AccessDenied);
    await expect(getCommissionsOwedCents()).rejects.toBeInstanceOf(AccessDenied);
    await expect(getOwnerPayouts(ownerAccountId)).rejects.toBeInstanceOf(AccessDenied);
  });
});

describe("An admin in the broker portal", () => {
  it("gets a broker's Trips: their own and the unassigned rows, no KOS keeps, no assigning, no owner filter", async () => {
    const w = await fleetWeek();
    const { ownerAccountId: elsewhere } = await makeOwner();
    session.user = sessionOf(w.admin.userId, ["admin", "broker"]);
    const ids = async (raw: { search: string; owner?: string }, portal: "admin" | "broker") =>
      (await getPipeline(raw, portal)).rows.map((r) => r.id);

    const own = await getPipeline({ search: w.theirs.guest }, "broker");
    expect(own.rows.map((r) => r.id)).toEqual([w.theirs.tripId]);
    expect(own.showKosKeeps).toBe(false);
    expect(own.canAssign).toBe(false);
    expect(own.rows.every((r) => r.kosKeepsCents === null && r.href.startsWith("/brokers/"))).toBe(true);
    expect(await ids({ search: w.free.guest }, "broker")).toEqual([w.free.tripId]);
    // The outside broker's trip isn't theirs, though their roles open it in /admin.
    expect(await ids({ search: w.mine.guest }, "broker")).toEqual([]);
    expect(await ids({ search: w.mine.guest }, "admin")).toEqual([w.mine.tripId]);
    // ?owner= is ignored in /brokers; in /admin the same filter leaves nothing.
    expect(await ids({ search: w.theirs.guest, owner: elsewhere }, "broker")).toEqual([w.theirs.tripId]);
    expect(await ids({ search: w.theirs.guest, owner: elsewhere }, "admin")).toEqual([]);
    const asAdmin = await getPipeline({ search: w.theirs.guest }, "admin");
    expect(asAdmin.showKosKeeps).toBe(true);
    expect(asAdmin.canAssign).toBe(true);
  });

  it("opens the trip page under /brokers, without the economics", async () => {
    const w = await fleetWeek();
    session.user = sessionOf(w.admin.userId, ["admin", "broker"]);
    const page = await getTripPage(w.theirs.tripId, "broker");
    expect(page.viewer.basePath).toBe("/brokers/trips");
    expect(page.viewer.canSeeEconomics).toBe(false);
    const asAdmin = await getTripPage(w.theirs.tripId, "admin");
    expect(asAdmin.viewer.basePath).toBe("/admin/trips");
    expect(asAdmin.viewer.canSeeEconomics).toBe(true);
  });

  it("finds free boats without KOS keeps", async () => {
    const w = await fleetWeek();
    session.user = sessionOf(w.admin.userId, ["admin", "broker"]);
    const raw = {
      date: localDate(tripWindow(44).startsAt, NY),
      start: "10:00",
      length: "4",
      guests: 6,
      regionId: "miami",
    };
    const found = await findFreeBoats(raw, "broker");
    expect(found.canSeeEconomics).toBe(false);
    expect(found.captainEstimateCents).toBeNull();
    expect(found.free.some((f) => f.boatId === w.boat.boatId)).toBe(true);
    expect(found.free.every((f) => f.quote === null || f.quote.kosKeepsCents === null)).toBe(true);
    expect((await findFreeBoats(raw, "admin")).canSeeEconomics).toBe(true);
  });
});
