import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  boatExternalCalendarEvents,
  boatExternalCalendars,
  busyTimes,
  tripFigures,
  trips,
} from "@/database/schema";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { reserveWithoutPayment } from "@/features/trips/use-cases/reserve-without-payment";
import type { StaffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { AccessDenied } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeBroker,
  makeOwner,
  makeStaff,
  refigure,
  sessionOf,
  tripWindow,
  unique,
} from "./setup";

/**
 * The broker portal (PORTALS 5.1): what a broker can and can't see.
 * - Calendar: the whole fleet, but only their own trips carry a guest and
 *   open; every other trip, hold, block and imported event is just Busy for
 *   its hours, an admin's in the broker portal too; no owners' names or owner
 *   filter, team broker or not.
 * - Search: their own trips, under /brokers; never another broker's.
 * - Earnings: every trip of theirs, each one opening.
 * - Trips: only their own rows, no KOS keeps; and the admin's money,
 *   commissions and owner pay doors refuse them.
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

/** A trip on a KOS fleet boat, quoted with no message sent, by `actor` (who is then Assigned; a broker's guest is their client). */
async function tripBy(
  actor: StaffActor,
  boatId: string,
  days: number
): Promise<{ tripId: string; guest: string; number: number }> {
  const guest = `Guest ${unique("bp")}`;
  const made = await runUseCase(
    createTrip,
    {
      customer: { name: guest, email: `${unique("customer")}@guests.test`, source: "staff" },
      boats: [{ boatId, ...tripWindow(days), guestCount: 6 }],
      source: "PHONE",
      send: { email: false, sms: false },
    },
    actor
  );
  return { tripId: made.tripId, guest, number: made.number };
}

async function unassign(tripId: string): Promise<void> {
  await inTransaction((tx) => tx.update(trips).set({ staffUserId: null }).where(eq(trips.id, tripId)));
}

/**
 * One boat with a broker's trip, an admin's, an unassigned one, an owner's
 * block and another broker's trip, on five days (none on the 44th: Free boats looks there).
 */
async function fleetWeek() {
  const admin = await makeStaff();
  const outsider = await makeBroker({ rateBps: 2000 });
  const team = await makeBroker({ rateBps: 2000, isTeam: true });
  const rival = await makeBroker({ rateBps: 2000 });
  const { ownerAccountId } = await makeOwner();
  await makeBoat({ ownerAccountId }); // so the owner is on the owner filter
  const boat = await makeBoat();
  const mine = await tripBy(outsider.actor, boat.boatId, 40);
  const theirs = await tripBy(admin.actor, boat.boatId, 41);
  const free = await tripBy(admin.actor, boat.boatId, 42);
  const rivals = await tripBy(rival.actor, boat.boatId, 45);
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
  return {
    admin,
    outsider,
    team,
    ownerAccountId,
    boat,
    mine,
    theirs,
    free,
    rivals,
    from: localDate(tripWindow(40).startsAt, NY),
  };
}

describe("The broker's Calendar", () => {
  it("shows a broker their own trips, and everything else on the boat as just Busy", async () => {
    const w = await fleetWeek();
    const elsewhere = tripWindow(46, 6);
    await inTransaction(async (tx) => {
      const [calendar] = await tx
        .insert(boatExternalCalendars)
        .values({ boatId: w.boat.boatId, name: "Boatsetter", icalUrl: "https://calendar.test/b.ics" })
        .returning({ id: boatExternalCalendars.id });
      await tx.insert(boatExternalCalendarEvents).values({
        externalCalendarId: calendar.id,
        boatId: w.boat.boatId,
        uid: unique("evt"),
        summary: "Boatsetter: Jane Doe x6",
        startTime: elsewhere.startsAt,
        endTime: elsewhere.endsAt,
      });
    });
    session.user = sessionOf(w.outsider.userId, ["broker"]);
    const vm = await getFleetCalendar({ from: w.from, range: "14", boatIds: [w.boat.boatId] });

    expect(vm.tripsBase).toBe("/brokers/trips");
    expect(vm.opensBoats).toBe(false);
    expect(vm.canBlock).toBe(false);
    expect(vm.othersBusy).toBe(true);
    expect(vm.owners).toEqual([]); // no owners' names for a broker
    const items = vm.rows.find((r) => r.boatId === w.boat.boatId)?.items ?? [];

    const own = items.filter((i) => i.tripId === w.mine.tripId);
    expect(own).not.toHaveLength(0);
    for (const i of own) {
      expect(i).toMatchObject({ guestName: w.mine.guest, tripRef: formatTripRef(w.mine.number) });
    }
    // The admin's, the unassigned and the rival broker's trips, the owner's block and the import.
    const busy = items.filter((i) => i.tripId !== w.mine.tripId);
    expect(busy).toHaveLength(5);
    for (const i of busy) {
      expect(i).toEqual({
        id: expect.any(String),
        boatId: w.boat.boatId,
        kind: "busy",
        startsAt: expect.any(Date),
        endsAt: expect.any(Date),
        tripId: null,
        tripRef: null,
        guestName: null,
        busyKind: null,
        note: null,
        clash: false,
      });
    }
    const shown = JSON.stringify(vm);
    for (const other of [w.theirs, w.free, w.rivals]) {
      for (const leak of [other.guest, other.tripId, formatTripRef(other.number)]) {
        expect(shown).not.toContain(leak);
      }
    }
    for (const leak of ["Owner's family weekend", "OWNER_USE", "Jane Doe", "Boatsetter"]) {
      expect(shown).not.toContain(leak);
    }
  });

  it("is Busy the same for an admin who opens the broker portal's Calendar", async () => {
    const w = await fleetWeek();
    session.user = sessionOf(w.admin.userId, ["admin"]);
    const vm = await getFleetCalendar(
      { from: w.from, range: "14", boatIds: [w.boat.boatId] },
      "broker"
    );
    expect(vm.othersBusy).toBe(true);
    const items = vm.rows[0]?.items ?? [];
    // Their own trip shows; the rest, the broker's included, is Busy.
    expect(items.find((i) => i.tripId === w.theirs.tripId)?.guestName).toBe(w.theirs.guest);
    expect(items.filter((i) => i.kind === "busy")).toHaveLength(4);
    expect(JSON.stringify(vm)).not.toContain(w.mine.guest);
  });

  it("ignores any broker's owner filter and names no owners, a team broker's too", async () => {
    const w = await fleetWeek();
    const { ownerAccountId: elsewhere } = await makeOwner();
    const input = { from: w.from, range: "14", boatIds: [w.boat.boatId], ownerAccountId: elsewhere };

    for (const broker of [w.outsider, w.team]) {
      session.user = sessionOf(broker.userId, ["broker"]);
      const vm = await getFleetCalendar(input);
      expect(vm.rows.map((r) => r.boatId)).toEqual([w.boat.boatId]);
      expect(vm.owners).toEqual([]);
      expect(JSON.stringify(vm)).not.toContain(w.theirs.guest);
    }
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
    expect(vm.othersBusy).toBe(false);
    expect(items.some((i) => i.kind === "busy")).toBe(false);
  });

  it("is closed to a guest", async () => {
    const w = await fleetWeek();
    session.user = sessionOf(w.admin.userId, ["customer"]);
    await expect(getFleetCalendar({ from: w.from })).rejects.toBeInstanceOf(AccessDenied);
  });
});

describe("The broker's search", () => {
  it("finds their own trips, under /brokers, and nobody else's or nobody's yet", async () => {
    const w = await fleetWeek();
    session.user = sessionOf(w.outsider.userId, ["broker"]);

    expect(await searchBroker(w.mine.guest)).toEqual([
      expect.objectContaining({ kind: "trip", id: w.mine.tripId, url: `/brokers/trips/${w.mine.tripId}` }),
    ]);
    expect(await searchBroker(w.free.guest)).toEqual([]);
    expect(await searchBroker(w.theirs.guest)).toEqual([]);
    expect(await searchBroker(w.rivals.guest)).toEqual([]);
    expect(await searchBroker(String(w.theirs.number))).not.toContainEqual(
      expect.objectContaining({ id: w.theirs.tripId })
    );
    await expect(searchAdmin(w.theirs.guest)).rejects.toBeInstanceOf(AccessDenied);
  });
});

describe("The broker's Earnings", () => {
  it("lists every trip of theirs, and opens each one", async () => {
    const admin = await makeStaff();
    const broker = await makeBroker({ rateBps: 2000 });
    const boat = await makeBoat();
    const own = await tripBy(broker.actor, boat.boatId, 50);
    const again = await tripBy(broker.actor, boat.boatId, 51);
    const kos = await tripBy(admin.actor, boat.boatId, 52);
    for (const t of [own, again, kos]) {
      await runUseCase(reserveWithoutPayment, { tripId: t.tripId, reason: "Pays on the day" }, admin.actor);
    }

    session.user = sessionOf(broker.userId, ["broker"]);
    const earnings = await getMyEarnings();
    const ids = [own.tripId, again.tripId].sort();
    expect(earnings?.lines.map((l) => l.tripId).sort()).toEqual(ids);
    expect(earnings?.lines.every((l) => l.state === "ESTIMATE")).toBe(true);
    expect(earnings?.opensTripIds.sort()).toEqual(ids);
  });
});

describe("What a broker can't reach", () => {
  it("has no KOS keeps on Trips, and only their own rows", async () => {
    const w = await fleetWeek();
    session.user = sessionOf(w.outsider.userId, ["broker"]);
    const mine = await getPipeline({ search: w.mine.guest }, "broker");
    expect(mine.showKosKeeps).toBe(false);
    expect(mine.rows.map((r) => r.id)).toEqual([w.mine.tripId]);
    expect(mine.rows.every((r) => r.kosKeepsCents === null && r.href.startsWith("/brokers/"))).toBe(true);
    for (const other of [w.theirs, w.free, w.rivals]) {
      expect((await getPipeline({ search: other.guest }, "broker")).rows).toEqual([]);
    }
  });

  it("is refused the admin's money, commissions and owner pay", async () => {
    const broker = await makeBroker({ isTeam: true });
    const { ownerAccountId } = await makeOwner();
    session.user = sessionOf(broker.userId, ["broker"]);
    await expect(getMoneyToCollect()).rejects.toBeInstanceOf(AccessDenied);
    await expect(getMoneyToPay()).rejects.toBeInstanceOf(AccessDenied);
    await expect(getCommissionsBoard({})).rejects.toBeInstanceOf(AccessDenied);
    await expect(getCommissionsOwedCents()).rejects.toBeInstanceOf(AccessDenied);
    await expect(getOwnerPayouts(ownerAccountId)).rejects.toBeInstanceOf(AccessDenied);
  });
});

describe("A trip whose money isn't worked out yet", () => {
  it("keeps its captain on Trips, with Total and Paid empty", async () => {
    const w = await fleetWeek();
    await runUseCase(reserveWithoutPayment, { tripId: w.mine.tripId, reason: "Pays on the day" }, w.admin.actor);
    await inTransaction((tx) => tx.delete(tripFigures).where(eq(tripFigures.tripId, w.mine.tripId)));
    session.user = sessionOf(w.outsider.userId, ["broker"]);
    const [row] = (await getPipeline({ search: w.mine.guest }, "broker")).rows;
    expect(row).toMatchObject({ id: w.mine.tripId, totalCents: null, paid: null });
    // No payment emblem without the money; the missing captain still shows.
    expect(row.emblems.map((e) => e.kind)).toEqual(["captain"]);
    await refigure(w.mine.tripId);
  });
});

describe("An admin in the broker portal", () => {
  it("gets a broker's Trips: only their own rows, no KOS keeps, no assigning, no owner filter", async () => {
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
    expect(await ids({ search: w.free.guest }, "broker")).toEqual([]);
    expect(await ids({ search: w.free.guest }, "admin")).toEqual([w.free.tripId]);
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
