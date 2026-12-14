import { eq, ne, TransactionRollbackError } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { regions, tripBoats, tripFigures } from "@/database/schema";
import { sailTotals, sailTotalsBy } from "@/features/money/queries/finance.reads";
import { financialsScope } from "@/features/money/queries/financials.reads";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { paymentsSplit } from "@/features/reports/domain/dashboard";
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
 * - A link's region counts only when it is one of several active regions.
 * - The guests' balance in a period across today splits into trips still to
 *   sail and trips that sailed, which add up to it, in the region picked.
 * - A booked trip with no sail day is in no period, all time included, so
 *   all time's totals are its years added up.
 * - The doors need trip:view-all and trip:view-economics; the company take
 *   needs company:view and every region; the shared blocks print what
 *   Financials prints.
 */

const request = vi.hoisted(() => ({ user: null as SessionUser | null }));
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
  it("counts a region only when it is one of several active ones", async () => {
    await signInAs(["admin", "superadmin"]);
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

    // With Miami the only active region, a link's region is ignored. The trial's other regions hold
    // boats, so the use case won't switch them off: turn them off inside a transaction that is rolled
    // back, and read the scope through it.
    await expect(
      inTransaction(async (tx) => {
        await tx.update(regions).set({ isActive: false }).where(ne(regions.id, "miami"));
        const alone = await financialsScope(tx, { period: null, region: "miami" }, now);
        expect(alone).toMatchObject({ regionId: null, regionChoices: [] });
        expect(alone.scope.regionId).toBeUndefined();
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
  const periodDoors = [
    () => dashboard.getDashboardPerformance({}),
    () => dashboard.getDashboardSources({}),
    () => dashboard.getDashboardBrokers({}),
    () => dashboard.getCashPosition(),
  ];

  it("refuses someone without the company's economics, and no one signed in", async () => {
    await signInAs(["broker"]);
    for (const door of [...periodDoors, () => dashboard.getUpcomingTrips()]) {
      await expect(door()).rejects.toBeInstanceOf(AccessDenied);
    }
    request.user = null;
    for (const door of periodDoors) await expect(door()).rejects.toBeInstanceOf(AccessDenied);
  });

  it("shows the company take only to a super admin with every region", async () => {
    await signInAs(["admin"]);
    expect((await dashboard.getDashboardPerformance({})).companyTakeCents).toBeNull();

    await signInAs(["admin", "superadmin"]);
    expect(typeof (await dashboard.getDashboardPerformance({})).companyTakeCents).toBe("number");
    const inMiami = await dashboard.getDashboardPerformance({ region: "miami" });
    expect(inMiami.regionId).toBe("miami");
    expect(inMiami.companyTakeCents).toBeNull();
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
      expect(sources.sources).toEqual(financials.sources);
      expect(brokers.rows).toEqual(financials.brokers);
      if (financials.now) expect(await dashboard.getCashPosition()).toEqual(financials.now);
    }
  });
});
