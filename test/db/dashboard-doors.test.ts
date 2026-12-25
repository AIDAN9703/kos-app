import { eq, ne, TransactionRollbackError } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { regions, tripBoats, tripFigures } from "@/database/schema";
import { sailTotals, sailTotalsBy } from "@/features/money/queries/finance.reads";
import { financialsScope } from "@/features/money/queries/financials.reads";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { paymentsSplit } from "@/features/reports/domain/dashboard";
import type { UpcomingVM } from "@/features/reports/dashboard.types";
import { aheadTotals } from "@/features/reports/queries/dashboard.reads";
import { addDays, teamToday } from "@/shared/domain/local-time";
import type { RegionId } from "@/shared/domain/values";
import type { Role } from "@/shared/lib/auth/permissions";
import type { StaffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  DEPOSIT_CENTS,
  makeBoat,
  makeQuotedTrip,
  makeStaff,
  payInFull,
  refigure,
  sessionOf,
  TOTAL_CENTS,
  tripWindow,
  unique,
} from "./setup";

/**
 * The dashboard's doors and the pieces they share with Financials, on the
 * test branch. Only the staff session the doors check is a stand-in. Other
 * files' trips share the branch, so sums are compared before and after.
 * - A link's region counts only when it is one of several to pick from: the
 *   active ones, and an off one with trips in the period or picked already.
 * - The guests' balance in a period across today splits into trips still to
 *   sail and trips that sailed, which add up to it, in the region picked.
 * - A booked trip with no sail day is in no period, all time included, so
 *   all time's totals are its years added up.
 * - The doors need trip:view-all and trip:view-economics; the company take
 *   needs company:view and every region; the shared blocks print what
 *   Financials prints.
 * - Who sees the money (PORTALS 9.1): admins, super admins and Finance,
 *   until this browser's Hide money switch is on; Operations never (counts
 *   only, refused by the money doors and the switch); Marketing, a broker and
 *   no one signed in at no door. With money off, no door they open gives an
 *   amount: chips in words, sources counted only, trips with no cents.
 */

const request = vi.hoisted(() => ({ user: null as SessionUser | null }));
/** This browser's Hide money cookie, and every write the switch made. */
const browser = vi.hoisted(() => ({ hideMoney: false, writes: [] as boolean[] }));
vi.mock("@/features/reports/hide-money", () => ({
  HIDE_MONEY_COOKIE: "kos_hide_money",
  readHideMoney: async () => browser.hideMoney,
  writeHideMoney: async (hide: boolean) => {
    browser.writes.push(hide);
    browser.hideMoney = hide;
  },
}));
afterEach(() => {
  browser.hideMoney = false;
  browser.writes.length = 0;
});
// Each door reads once per request in Next; here every call is a new request.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  return {
    assertCan: async (asked: Parameters<typeof rolesCan>[1]) => {
      if (!request.user) throw new Denied("Not authenticated", 401);
      if (!rolesCan(request.user.roles, asked)) throw new Denied();
      return request.user;
    },
    can: (user: SessionUser, asked: Parameters<typeof rolesCan>[1]) => rolesCan(user.roles, asked),
  };
});

const dashboard = await import("@/features/reports/dashboard.data");
const money = await import("@/features/money/money.data");

async function signInAs(roles: Role[]): Promise<StaffActor> {
  const { actor, userId } = await makeStaff(roles);
  request.user = sessionOf(userId, roles);
  return actor;
}

/**
 * A Miami boat's trip five days out with its balance still owed: booked a
 * month out on its deposit (a deposit books a trip only outside its
 * balance-due window), then moved.
 */
async function owingTripSoon(staff: StaffActor) {
  const trip = await depositTrip(staff, tripWindow(30));
  const moved = tripWindow(5);
  await db
    .update(tripBoats)
    .set({ startsAt: moved.startsAt, endsAt: moved.endsAt })
    .where(eq(tripBoats.id, trip.tripBoatId));
  await refigure(trip.tripId);
  return trip;
}

/** Every key under `value` that names money (cents or gross), with its path. */
function moneyKeys(value: unknown, path = ""): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => moneyKeys(v, `${path}[${i}]`));
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.entries(value).flatMap(([k, v]) => [
      ...(/cents|gross/i.test(k) ? [`${path}.${k}`] : []),
      ...moneyKeys(v, `${path}.${k}`),
    ]);
  }
  return [];
}

/** The money chip's words on this trip's row of Upcoming trips. */
function moneyChipOf(upcoming: UpcomingVM, tripId: string): string | undefined {
  const row = upcoming.days.flatMap((d) => d.rows).find((r) => r.tripId === tripId);
  return row?.chips.find((c) => c.kind === "money")?.label;
}

/** What the money-free Dashboard reads, for a link. */
async function moneyFreeDoors(raw: { period?: string; region?: string } = {}) {
  const [period, upcoming, sources, trips] = await Promise.all([
    dashboard.getDashboardPeriod(raw),
    dashboard.getUpcomingTrips(),
    dashboard.getDashboardSources(raw),
    dashboard.getDashboardTrips(raw),
  ]);
  return { period, upcoming, sources, trips };
}

/** No amount anywhere: no money key, no "$" on a chip, sources counted only. */
function expectNoMoney(read: Awaited<ReturnType<typeof moneyFreeDoors>>) {
  expect(moneyKeys(read)).toEqual([]);
  const labels = read.upcoming.days.flatMap((d) =>
    d.rows.flatMap((r) => r.chips.map((c) => c.label))
  );
  expect(labels.filter((l) => l.includes("$"))).toEqual([]);
  expect(read.sources.money).toBe(false);
}

/** A Miami boat's trip in this window, with only the deposit paid. */
async function depositTrip(staff: StaffActor, window: { startsAt: Date; endsAt: Date }) {
  const trip = await makeQuotedTrip(staff, (await makeBoat()).boatId, { window });
  await runUseCase(
    recordManualPayment,
    {
      tripId: trip.tripId,
      amountCents: DEPOSIT_CENTS,
      method: "ZELLE",
      receivedAt: new Date(),
      reference: unique("zelle"),
      idempotencyKey: unique("pay"),
    },
    staff
  );
  return trip;
}

describe("the period a link picks", () => {
  it("counts a region only when it is one of several to pick from", async () => {
    const staff = await signInAs(["admin", "superadmin"]);
    const now = new Date();
    const scopeFor = (region: string | null) => financialsScope(db, { period: null, region }, now);

    const miami = await scopeFor("miami");
    expect(miami.regionChoices.length).toBeGreaterThan(1);
    expect(miami).toMatchObject({
      regionId: "miami",
      scope: { regionId: "miami" },
      instants: { regionId: "miami" },
    });
    for (const unknown of ["atlantis", null]) {
      const s = await scopeFor(unknown);
      expect(s.regionId).toBeNull();
      expect(s.scope.regionId).toBeUndefined();
      expect(s.instants.regionId).toBeUndefined();
    }

    // With Miami the only region to pick from, a link's region is ignored: every other one is off,
    // with no trip in 1999. The trial's other regions hold boats, so the use case won't switch them
    // off: turn them off inside a transaction that is rolled back, and read the scope through it.
    await expect(
      inTransaction(async (tx) => {
        await tx.update(regions).set({ isActive: false }).where(ne(regions.id, "miami"));
        const alone = await financialsScope(tx, { period: "1999", region: "miami" }, now);
        expect(alone).toMatchObject({ regionId: null, regionChoices: [] });
        expect(alone.scope.regionId).toBeUndefined();
        tx.rollback();
      })
    ).rejects.toBeInstanceOf(TransactionRollbackError);

    // An off region is offered in a period its trips sail in, and named for the CSV in any.
    const window = tripWindow(30);
    await depositTrip(staff, window);
    const year = String(window.startsAt.getUTCFullYear());
    await expect(
      inTransaction(async (tx) => {
        await tx.update(regions).set({ isActive: false }).where(eq(regions.id, "miami"));
        const ids = async (period: string, region: string | null = null) =>
          (await financialsScope(tx, { period, region }, now)).regionChoices.map((r) => r.id);
        expect(await ids(year)).toContain("miami");
        expect(await ids("1999")).not.toContain("miami");
        expect(await ids("1999", "miami")).toContain("miami");
        const { regions: named } = await financialsScope(tx, { period: "1999", region: null }, now);
        expect(named).toContainEqual({ id: "miami", name: "Miami" });
        tx.rollback();
      })
    ).rejects.toBeInstanceOf(TransactionRollbackError);
  });
});

describe("the guests' payments", () => {
  it("split a period across today into trips still to sail and trips that sailed, in its region", async () => {
    const staff = await signInAs(["admin"]);
    const now = new Date();
    const today = teamToday(now);
    const range = { from: addDays(today, -10), before: addDays(today, 11) };
    const split = async (regionId?: RegionId) => {
      const scope = { ...range, regionId };
      const [totals, ahead] = await Promise.all([
        sailTotals(db, scope),
        aheadTotals(db, scope, today),
      ]);
      return paymentsSplit(totals, ahead);
    };
    const before = {
      all: await split(),
      miami: await split("miami"),
      greece: await split("greece"),
    };

    // A deposit books a trip only outside its balance-due window, so both are booked a month out,
    // then moved: one five days ahead, one five days back (it sailed, its balance still owed).
    for (const days of [5, -5]) {
      const trip = await depositTrip(staff, tripWindow(30));
      const moved = tripWindow(days);
      await db
        .update(tripBoats)
        .set({ startsAt: moved.startsAt, endsAt: moved.endsAt })
        .where(eq(tripBoats.id, trip.tripBoatId));
      await refigure(trip.tripId);
    }

    const owed = TOTAL_CENTS - DEPOSIT_CENTS;
    for (const regionId of [undefined, "miami"] as const) {
      const after = await split(regionId);
      const was = regionId ? before.miami : before.all;
      expect(after.aheadBalanceCents - was.aheadBalanceCents).toBe(owed);
      expect(after.sailedBalanceCents - was.sailedBalanceCents).toBe(owed);
      expect(after.balanceCents - was.balanceCents).toBe(2 * owed);
      expect(after.aheadBalanceCents + after.sailedBalanceCents).toBe(after.balanceCents);
    }
    expect(await split("greece")).toEqual(before.greece);

    // The door reads the same: this month's split adds up too.
    const { payments } = await dashboard.getDashboardPerformance({});
    expect(payments.aheadBalanceCents + payments.sailedBalanceCents).toBe(payments.balanceCents);
  });

  it("leave a booked trip with no sail day out of every period, all time too", async () => {
    const staff = await signInAs(["admin"]);
    const trip = await makeQuotedTrip(staff, (await makeBoat()).boatId, { window: tripWindow(40) });
    await payInFull(staff, trip.tripId);
    const before = await sailTotals(db, {});

    // Only a trip with no boat row has no sail day; the row stands in for one here.
    await db.update(tripFigures).set({ sailsOn: null }).where(eq(tripFigures.tripId, trip.tripId));
    try {
      const allTime = await sailTotals(db, {});
      expect(allTime.trips).toBe(before.trips - 1);
      expect(allTime.grossCents).toBe(before.grossCents - TOTAL_CENTS);
      // All time's years add up to it, and the door's bars to its totals.
      const years = await sailTotalsBy(db, {}, "year");
      expect(years.reduce((n, y) => n + y.trips, 0)).toBe(allTime.trips);
      const { totals, series } = await dashboard.getDashboardPerformance({ period: "all" });
      expect(series.reduce((n, s) => n + s.trips, 0)).toBe(totals.trips);
      expect(series.reduce((n, s) => n + s.gmvCents, 0)).toBe(totals.gmvCents);
    } finally {
      await refigure(trip.tripId);
    }
  });
});

describe("who sees the dashboard", () => {
  /** The money doors: the page mounts them only with money shown. The switch needs the money too. */
  const moneyDoors = [
    () => dashboard.getDashboardPerformance({}),
    () => dashboard.getDashboardBrokers({}),
    () => dashboard.getCashPosition(),
    () => dashboard.getOwnerPayouts(),
    () => dashboard.setHideMoney({ hide: true }),
  ];
  /** The doors every viewer of the Dashboard opens (every trip). */
  const everyTripDoors = [
    () => dashboard.getMoneyView(),
    () => dashboard.getDashboardPeriod({}),
    () => dashboard.getUpcomingTrips(),
    () => dashboard.getDashboardSources({}),
    () => dashboard.getDashboardTrips({}),
  ];

  it("refuses a broker, Marketing and no one signed in at every door, the switch included", async () => {
    for (const roles of [["broker"], ["marketing"]] as Role[][]) {
      await signInAs(roles);
      for (const door of [...moneyDoors, ...everyTripDoors]) {
        await expect(door()).rejects.toBeInstanceOf(AccessDenied);
      }
    }
    request.user = null;
    for (const door of [...moneyDoors, ...everyTripDoors]) {
      await expect(door()).rejects.toBeInstanceOf(AccessDenied);
    }
    expect(browser.writes).toEqual([]);
  });

  it("shows the company take only to a super admin, or Finance, with every region", async () => {
    await signInAs(["admin"]);
    expect((await dashboard.getDashboardPerformance({})).companyTakeCents).toBeNull();

    for (const roles of [["admin", "superadmin"], ["finance"]] as Role[][]) {
      await signInAs(roles);
      expect(typeof (await dashboard.getDashboardPerformance({})).companyTakeCents).toBe("number");
      const inMiami = await dashboard.getDashboardPerformance({ region: "miami" });
      expect(inMiami.regionId).toBe("miami");
      expect(inMiami.companyTakeCents).toBeNull();
    }
  });

  it("prints what Financials prints for the same link", async () => {
    await signInAs(["admin", "superadmin"]);
    for (const raw of [{}, { period: "all" }, { region: "miami" }]) {
      const financials = await money.getFinancials(raw);
      const [performance, sources, brokers] = await Promise.all([
        dashboard.getDashboardPerformance(raw),
        dashboard.getDashboardSources(raw),
        dashboard.getDashboardBrokers(raw),
      ]);
      const all = financials.statement.all;
      expect(performance.totals).toMatchObject({
        gmvCents: all.grossCents,
        revenueCents: all.kosNetCents,
        trips: all.trips,
      });
      expect(sources.money).toBe(true);
      expect(sources.sources).toEqual(financials.sources);
      expect(brokers.rows).toEqual(financials.brokers);
      if (financials.now) expect(await dashboard.getCashPosition()).toEqual(financials.now);
    }
  });

  it("gives admins, super admins and Finance the money, with amounts on the chips", async () => {
    const staff = await signInAs(["admin"]);
    const trip = await owingTripSoon(staff);
    for (const roles of [["admin"], ["admin", "superadmin"], ["finance"]] as Role[][]) {
      await signInAs(roles);
      expect(await dashboard.getMoneyView()).toEqual({
        allowed: true,
        hidden: false,
        shown: true,
        payouts: true,
        commissions: true,
      });
      expect(moneyChipOf(await dashboard.getUpcomingTrips(), trip.tripId)).toMatch(
        /^\$[\d,]+ (due|overdue)$/
      );
      // Owner payouts is Cash position's owners, behind its own door.
      const [payouts, cash] = await Promise.all([
        dashboard.getOwnerPayouts(),
        dashboard.getCashPosition(),
      ]);
      expect(payouts).toEqual({ owners: cash.owners });
      await expect(dashboard.getDashboardBrokers({})).resolves.toMatchObject({
        rows: expect.any(Array),
      });
    }
  });

  it("hides every amount from a viewer who switched money off, and keeps the money doors as the security line", async () => {
    const staff = await signInAs(["admin", "superadmin"]);
    const trip = await owingTripSoon(staff);

    expect(await dashboard.setHideMoney({ hide: true })).toEqual({ hide: true });
    expect(browser.writes).toEqual([true]);
    expect(await dashboard.getMoneyView()).toEqual({
      allowed: true,
      hidden: true,
      shown: false,
      payouts: true,
      commissions: true,
    });

    for (const raw of [{}, { period: "all" }, { region: "miami" }]) {
      const read = await moneyFreeDoors(raw);
      expectNoMoney(read);
      expect(moneyChipOf(read.upcoming, trip.tripId)).toMatch(/^Balance (due|overdue)$/);

      // The same bookings as Financials, counted only.
      const financials = await money.getFinancials(raw);
      const bySource = <T extends { source: string }>(rows: T[]) =>
        [...rows].sort((a, b) => a.source.localeCompare(b.source));
      expect(read.sources.sources.total).toBe(financials.sources.total);
      expect(bySource(read.sources.sources.rows)).toEqual(
        bySource(
          financials.sources.rows.map(({ source, count, share }) => ({ source, count, share }))
        )
      );

      // The Trips chart and Performance's Trips tab never disagree.
      const performance = await dashboard.getDashboardPerformance(raw);
      expect(read.trips.total).toBe(performance.totals.trips);
      expect(read.trips.series.map((t) => [t.key, t.trips, t.inPeriod, t.ahead])).toEqual(
        performance.series.map((t) => [t.key, t.trips, t.inPeriod, t.ahead])
      );
    }

    // A display preference: the money doors still answer the money permission.
    await expect(dashboard.getCashPosition()).resolves.toMatchObject({
      heldCents: expect.any(Number),
    });

    // Switched back on: the amounts return.
    expect(await dashboard.setHideMoney({ hide: false })).toEqual({ hide: false });
    expect(browser.writes).toEqual([true, false]);
    expect((await dashboard.getMoneyView()).shown).toBe(true);
    expect((await dashboard.getDashboardSources({})).money).toBe(true);
    expect(moneyChipOf(await dashboard.getUpcomingTrips(), trip.tripId)).toMatch(/^\$/);
  });

  it("refuses a switch that isn't on or off", async () => {
    await signInAs(["admin"]);
    for (const raw of [{ hide: "yes" }, {}, null]) {
      await expect(dashboard.setHideMoney(raw)).rejects.toThrow();
    }
    expect(browser.writes).toEqual([]);
  });

  it("gives Operations counts only, whatever the browser says, and no money door or switch", async () => {
    const staff = await signInAs(["admin"]);
    const trip = await owingTripSoon(staff);
    await signInAs(["ops"]);

    for (const hideMoney of [false, true]) {
      browser.hideMoney = hideMoney;
      expect(await dashboard.getMoneyView()).toEqual({
        allowed: false,
        hidden: false,
        shown: false,
        payouts: false,
        commissions: false,
      });
      const read = await moneyFreeDoors();
      expectNoMoney(read);
      expect(moneyChipOf(read.upcoming, trip.tripId)).toMatch(/^Balance (due|overdue)$/);
      expect(read.upcoming.counts.next30).toBeGreaterThanOrEqual(1);
    }

    for (const door of moneyDoors) await expect(door()).rejects.toBeInstanceOf(AccessDenied);
    expect(browser.writes).toEqual([]);
  });
});
