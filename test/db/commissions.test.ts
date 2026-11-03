import { describe, expect, it, vi } from "vitest";
import { asc, eq } from "drizzle-orm";
import { db } from "@/database/client";
import { brokers, commissions, users } from "@/database/schema";
import { payCommissions } from "@/features/commissions/use-cases/pay-commissions";
import { payoutDay } from "@/features/owner-payouts/domain/payout-date";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { loadOneTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { cancelAndRefundFlow } from "@/features/trips/use-cases/cancel-and-refund.flow";
import { completeTrip } from "@/features/trips/use-cases/complete-trip";
import { markTripLost } from "@/features/trips/use-cases/mark-trip-lost";
import { reserveWithoutPayment } from "@/features/trips/use-cases/reserve-without-payment";
import { setBroughtBy } from "@/features/trips/use-cases/set-brought-by";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { addDays } from "@/shared/domain/local-time";
import type { StaffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { commissionAmountCents, payrollMonthOf, tripEconomics } from "@/shared/money";
import {
  eventsOf,
  makeBoat,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  TOTAL_CENTS,
  tripBoatsOf,
  tripRow,
  unique,
} from "./setup";

/**
 * Commission locking and payouts (PORTALS 10.1 rows 34–35, wave 5): the rate
 * is frozen on the trip when it's booked, the commission locks when the trip
 * is Completed (or Cancelled, on what KOS kept), a Lost trip pays none, and
 * Mark paid pays what's locked and payable, by Zelle or through payroll.
 * Nothing here messages anyone: commissions send no email or text.
 */

const NY = "America/New_York"; // the fixtures' boats are in Miami
const HOUR_MS = 3_600_000;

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

const { getCommissionsBoard, getMyEarnings, markCommissionsPaid } = await import(
  "@/features/commissions/commissions.data"
);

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

/** A broker with a login and a rate. */
async function makeBroker(rateBps: number, isTeam = false): Promise<{ userId: string; brokerId: string; name: string }> {
  const name = unique("broker");
  return inTransaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({ email: `${name}@kos.test`, username: name, name: `Broker ${name}`, role: "broker", emailVerified: true })
      .returning({ id: users.id });
    const [broker] = await tx
      .insert(brokers)
      .values({ userId: user.id, name: `Broker ${name}`, isTeam, defaultCommissionBps: rateBps, zelleContact: "3055550142" })
      .returning({ id: brokers.id });
    return { userId: user.id, brokerId: broker.id, name: `Broker ${name}` };
  });
}

async function commissionRows(tripId: string) {
  return db.select().from(commissions).where(eq(commissions.tripId, tripId)).orderBy(asc(commissions.createdAt));
}

async function kosKeeps(tripId: string): Promise<number> {
  const facts = await loadOneTripMoneyFacts(db, tripId);
  if (!facts) throw new Error(`No money facts for ${tripId}`);
  return tripEconomics({ ...facts, commissions: [] }).kosKeepsCents;
}

/** A KOS fleet trip the broker brought, quoted, then paid in full by Zelle: booked. */
async function bookedTrip(staff: StaffActor, brokerId: string) {
  const boat = await makeBoat();
  const trip = await makeQuotedTrip(staff, boat.boatId);
  await runUseCase(setBroughtBy, { tripId: trip.tripId, brokerId }, staff);
  expect(await commissionRows(trip.tripId)).toEqual([]); // quoted: nothing yet
  const paid = await runUseCase(
    recordManualPayment,
    {
      tripId: trip.tripId,
      amountCents: TOTAL_CENTS,
      method: "ZELLE",
      receivedAt: new Date(),
      reference: unique("zelle"),
      idempotencyKey: unique("pay"),
    },
    staff
  );
  expect(["RESERVED", "CONFIRMED"]).toContain((await tripRow(trip.tripId))?.stage);
  return { ...trip, zellePaymentId: paid.paymentId };
}

/** Mid-afternoon of that day in the team's zone: when staff mark it paid (a later day isn't allowed). */
const afternoonOf = (day: string) => new Date(`${day}T20:00:00Z`);

/** Completed an hour after its boat is back. */
async function complete(staff: StaffActor, tripId: string): Promise<{ at: Date; endsAt: Date }> {
  const [tb] = await tripBoatsOf(tripId);
  const at = new Date(tb.endsAt.getTime() + HOUR_MS);
  expect(await runUseCase(completeTrip, { tripId }, staff, { now: at })).toEqual({ completed: true });
  return { at, endsAt: tb.endsAt };
}

describe("Commission locking", () => {
  it("freezes the broker's rate when the trip is booked and locks the commission when it's completed", async () => {
    const staff = await makeStaff();
    const broker = await makeBroker(2000);
    const trip = await bookedTrip(staff.actor, broker.brokerId);

    const keeps = await kosKeeps(trip.tripId);
    const [booked] = await commissionRows(trip.tripId);
    expect(booked).toMatchObject({
      brokerId: broker.brokerId,
      role: "BROUGHT",
      status: "OWED",
      rateBps: 2000,
      amountCents: commissionAmountCents(keeps, 2000),
      lockedAt: null,
      payableOn: null,
    });

    // A new rate on the broker's page counts from their next booking, not this one.
    await inTransaction((tx) =>
      tx.update(brokers).set({ defaultCommissionBps: 3000 }).where(eq(brokers.id, broker.brokerId))
    );
    const { at, endsAt } = await complete(staff.actor, trip.tripId);
    const [locked] = await commissionRows(trip.tripId);
    expect(locked).toMatchObject({
      status: "OWED",
      rateBps: 2000,
      amountCents: commissionAmountCents(keeps, 2000),
      lockedAt: at,
      payableOn: payoutDay(endsAt, NY),
    });

    // The money card's figures: no longer an estimate.
    const facts = await loadOneTripMoneyFacts(db, trip.tripId);
    expect(tripEconomics(facts!, { broughtRateBps: 3000 })).toMatchObject({
      commissionCents: locked.amountCents,
      commissionEstimated: false,
    });
    const history = (await eventsOf(trip.tripId, EVENT_TYPES.COMMISSION_COMPUTED)).map((e) => e.summary);
    expect(history).toHaveLength(2);
    expect(history[0]).toBe(`Commission for ${broker.name}: 20% of KOS keeps`);
    expect(history[1]).toContain(`${broker.name}'s commission locked at $`);
    expect(await messagesKeyed(`commission`)).toEqual([]);
  });

  it("works a cancelled trip's commission out on what KOS kept after the refund", async () => {
    const staff = await makeStaff(["admin", "superadmin"]);
    const broker = await makeBroker(2000);
    const trip = await bookedTrip(staff.actor, broker.brokerId);

    await cancelAndRefundFlow(
      {
        tripId: trip.tripId,
        reason: "GUEST",
        note: null,
        notifyGuest: false,
        refundCents: 40_000,
        sentPaymentIds: [trip.zellePaymentId],
        idempotencyKey: unique("cancel"),
      },
      staff.actor
    );
    expect(await tripRow(trip.tripId)).toMatchObject({ stage: "CANCELLED" });
    const [row] = await commissionRows(trip.tripId);
    expect(row.status).toBe("OWED");
    expect(row.lockedAt).not.toBeNull();
    expect(row.payableOn).toBe(payoutDay(row.lockedAt!, NY));

    // The $400 went back: the commission is 20% of what KOS kept after it.
    const kept = await kosKeeps(trip.tripId);
    expect(kept).toBe(TOTAL_CENTS - 40_000);
    session.user = sessionOf(staff.userId, ["admin"]);
    const board = await getCommissionsBoard();
    const line = board.brokers.find((b) => b.brokerId === broker.brokerId)?.lines.find((l) => l.tripId === trip.tripId);
    expect(line).toMatchObject({ state: "OWED", amountCents: commissionAmountCents(kept, 2000), payableOn: row.payableOn });
  });

  it("pays none on a Lost trip, and follows Brought by to the new broker", async () => {
    const staff = await makeStaff();
    const first = await makeBroker(2000);
    const second = await makeBroker(1000);
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(staff.actor, boat.boatId);
    await runUseCase(setBroughtBy, { tripId: trip.tripId, brokerId: first.brokerId }, staff.actor);
    await runUseCase(reserveWithoutPayment, { tripId: trip.tripId, reason: "Pays on the day" }, staff.actor);
    expect((await commissionRows(trip.tripId)).map((r) => [r.brokerId, r.status, r.rateBps])).toEqual([
      [first.brokerId, "OWED", 2000],
    ]);

    await runUseCase(setBroughtBy, { tripId: trip.tripId, brokerId: second.brokerId }, staff.actor);
    const moved = await commissionRows(trip.tripId);
    expect(moved.map((r) => [r.brokerId, r.status, r.rateBps])).toEqual([
      [first.brokerId, "CANCELLED", 2000],
      [second.brokerId, "OWED", 1000],
    ]);

    await runUseCase(markTripLost, { tripId: trip.tripId, reason: "NO_ANSWER" }, staff.actor);
    expect((await commissionRows(trip.tripId)).map((r) => r.status)).toEqual(["CANCELLED", "CANCELLED"]);
    const summaries = (await eventsOf(trip.tripId, EVENT_TYPES.COMMISSION_COMPUTED)).map((e) => e.summary);
    expect(summaries).toContain(`${first.name}'s commission cancelled: someone else brought it`);
    expect(summaries).toContain(`${second.name}'s commission cancelled: the trip was lost`);
  });
});

describe("Commission payouts", () => {
  it("pays an outside broker's locked commission by Zelle once it's payable, and only once", async () => {
    const staff = await makeStaff(["admin", "superadmin"]);
    const broker = await makeBroker(2000);
    const done = await bookedTrip(staff.actor, broker.brokerId);
    await complete(staff.actor, done.tripId);
    const upcoming = await bookedTrip(staff.actor, broker.brokerId);
    const [row] = await commissionRows(done.tripId);
    const [estimate] = await commissionRows(upcoming.tripId);
    const pay = (ids: string[], paidOn: string, brokerId = broker.brokerId) =>
      runUseCase(payCommissions, { brokerId, commissionIds: ids, paidOn, reference: "ZL-8841" }, staff.actor, {
        now: afternoonOf(paidOn),
      });

    await expect(pay([row.id], addDays(row.payableOn!, -1))).rejects.toThrow("isn't payable until");
    // A day still to come can't be picked to get past the payable day.
    await expect(
      runUseCase(
        payCommissions,
        { brokerId: broker.brokerId, commissionIds: [row.id], paidOn: row.payableOn!, reference: null },
        staff.actor,
        { now: afternoonOf(addDays(row.payableOn!, -1)) }
      )
    ).rejects.toThrow("hasn't happened yet");
    await expect(pay([estimate.id], row.payableOn!)).rejects.toThrow("isn't done yet");
    const other = await makeBroker(2000);
    await expect(pay([row.id], row.payableOn!, other.brokerId)).rejects.toBeInstanceOf(RuleError);

    expect(await pay([row.id], row.payableOn!)).toEqual({ paidCents: row.amountCents, count: 1 });
    const [paid] = await commissionRows(done.tripId);
    expect(paid).toMatchObject({
      status: "PAID",
      paidVia: "ZELLE",
      reference: "ZL-8841",
      amountCents: row.amountCents,
      paidAt: new Date(`${row.payableOn}T12:00:00Z`),
    });
    const [event] = await eventsOf(done.tripId, EVENT_TYPES.COMMISSION_PAID);
    expect(event.summary).toBe(`Commission paid to ${broker.name}: ${formatDollars(row.amountCents)} by Zelle`);
    await expect(pay([row.id], row.payableOn!)).rejects.toThrow("already paid");
  });

  it("puts a team broker on the month's payroll list and pays it through payroll", async () => {
    const staff = await makeStaff(["admin", "superadmin"]);
    const broker = await makeBroker(1000, true);
    const trip = await bookedTrip(staff.actor, broker.brokerId);
    await complete(staff.actor, trip.tripId);
    const [row] = await commissionRows(trip.tripId);
    const month = payrollMonthOf(row.payableOn!);

    session.user = sessionOf(staff.userId, ["admin"]);
    const board = await getCommissionsBoard({ month });
    expect(board.payroll?.month).toBe(month);
    const listed = board.payroll?.rows.find((r) => r.brokerId === broker.brokerId);
    expect(listed).toMatchObject({ totalCents: row.amountCents });
    // Not payable until the day after the trip, which is still to come.
    expect(listed?.payableIds).toEqual([]);

    await runUseCase(
      payCommissions,
      { brokerId: broker.brokerId, commissionIds: [row.id], paidOn: row.payableOn!, reference: null },
      staff.actor,
      { now: afternoonOf(row.payableOn!) }
    );
    expect((await commissionRows(trip.tripId))[0]).toMatchObject({ status: "PAID", paidVia: "PAYROLL" });
  });

  it("shows a broker only their own earnings, and lets only super admins mark paid", async () => {
    const staff = await makeStaff();
    const mine = await makeBroker(2000);
    const theirs = await makeBroker(2000);
    const done = await bookedTrip(staff.actor, mine.brokerId);
    await complete(staff.actor, done.tripId);
    const upcoming = await bookedTrip(staff.actor, mine.brokerId);
    await bookedTrip(staff.actor, theirs.brokerId);

    session.user = sessionOf(mine.userId, ["broker"]);
    const earnings = await getMyEarnings();
    expect(earnings?.broker).toMatchObject({ brokerId: mine.brokerId, rateBps: 2000, paidVia: "ZELLE" });
    expect(earnings?.lines.map((l) => [l.tripId, l.state])).toEqual([
      [done.tripId, "OWED"],
      [upcoming.tripId, "ESTIMATE"],
    ]);
    const [locked] = await commissionRows(done.tripId);
    expect(earnings?.totals.owedCents).toBe(locked.amountCents);
    expect(earnings?.totals.estimateCents).toBe(commissionAmountCents(await kosKeeps(upcoming.tripId), 2000));

    await expect(getCommissionsBoard()).rejects.toBeInstanceOf(AccessDenied);
    await expect(
      markCommissionsPaid({ brokerId: mine.brokerId, commissionIds: [locked.id], paidOn: "2026-01-02" })
    ).rejects.toBeInstanceOf(AccessDenied);
    // An admin reads the board, without Mark paid.
    session.user = sessionOf(staff.userId, ["admin"]);
    expect((await getCommissionsBoard()).canPay).toBe(false);
    await expect(
      markCommissionsPaid({ brokerId: mine.brokerId, commissionIds: [locked.id], paidOn: "2026-01-02" })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect((await commissionRows(done.tripId))[0].status).toBe("OWED");
    session.user = null;
  });
});

function formatDollars(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
