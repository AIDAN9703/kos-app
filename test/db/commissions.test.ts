import { describe, expect, it, vi } from "vitest";
import { asc, eq } from "drizzle-orm";
import { db } from "@/database/client";
import { brokers, commissions, tripCosts, users } from "@/database/schema";
import { dayWords } from "@/features/commissions/domain/commission-words";
import { payCommissions } from "@/features/commissions/use-cases/pay-commissions";
import { payoutDay } from "@/features/owner-payouts/domain/payout-date";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { loadOneTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { cancelAndRefundFlow } from "@/features/trips/use-cases/cancel-and-refund.flow";
import { completeTrip } from "@/features/trips/use-cases/complete-trip";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { markTripLost } from "@/features/trips/use-cases/mark-trip-lost";
import { assignTrip } from "@/features/trips/use-cases/assign-trip";
import { reserveWithoutPayment } from "@/features/trips/use-cases/reserve-without-payment";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { addDays } from "@/shared/domain/local-time";
import type { StaffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  commissionAmountCents,
  commissionBases,
  payrollMonthOf,
  tripEconomics,
  type CommissionBases,
} from "@/shared/money";
import {
  assignToBroker,
  eventsOf,
  linkClient,
  makeBoat,
  makeBroker,
  makeClient,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  payInFull,
  sessionOf,
  TOTAL_CENTS,
  tripBoatsOf,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

/**
 * Commission locking and payouts (PORTALS 10.1 rows 34–35, wave 5): the
 * broker the trip is assigned to earns it. The rate is frozen on the trip
 * when it's booked, the commission locks when the trip is Completed (or
 * Cancelled, on what KOS kept), a Lost trip pays none, a trip moved to
 * someone else cancels what was owed and never touches what was paid, and
 * Mark paid pays what's locked and payable, by Zelle or (a team broker's
 * older ones) through payroll. Nothing here messages anyone: commissions
 * send no email or text.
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
const { getTripPage } = await import("@/features/trips/trip.data");

async function commissionRows(tripId: string) {
  return db.select().from(commissions).where(eq(commissions.tripId, tripId)).orderBy(asc(commissions.createdAt));
}

/** What a commission is a share of now (B42): the trip price, before tax and any commission. */
async function bases(tripId: string): Promise<CommissionBases> {
  const facts = await loadOneTripMoneyFacts(db, tripId);
  if (!facts) throw new Error(`No money facts for ${tripId}`);
  return commissionBases(tripEconomics({ ...facts, commissions: [] }));
}

const tripPrice = async (tripId: string) => (await bases(tripId)).tripPriceCents;

/** A KOS fleet trip assigned to the broker, quoted, then paid in full by Zelle: booked. */
async function bookedTrip(staff: StaffActor, brokerId: string) {
  const boat = await makeBoat();
  const trip = await makeQuotedTrip(staff, boat.boatId);
  await assignToBroker(trip.tripId, brokerId);
  expect(await commissionRows(trip.tripId)).toEqual([]); // quoted: nothing yet
  const paid = await payInFull(staff, trip.tripId);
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
    const broker = await makeBroker({ rateBps: 2000 });
    const trip = await bookedTrip(staff.actor, broker.brokerId);

    const price = await tripPrice(trip.tripId);
    const [booked] = await commissionRows(trip.tripId);
    expect(booked).toMatchObject({
      brokerId: broker.brokerId,
      role: "BROUGHT",
      status: "OWED",
      rateBps: 2000,
      basis: "TRIP_PRICE",
      amountCents: commissionAmountCents(price, 2000),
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
      basis: "TRIP_PRICE",
      amountCents: commissionAmountCents(price, 2000),
      lockedAt: at,
      payableOn: payoutDay(endsAt, NY),
    });

    // The money card's figures: no longer an estimate.
    const facts = await loadOneTripMoneyFacts(db, trip.tripId);
    expect(tripEconomics(facts!, { brokerRateBps: 3000 })).toMatchObject({
      commissionCents: locked.amountCents,
      commissionEstimated: false,
    });
    const history = (await eventsOf(trip.tripId, EVENT_TYPES.COMMISSION_COMPUTED)).map((e) => e.summary);
    expect(history).toHaveLength(2);
    expect(history[0]).toBe(`Commission for ${broker.name}: 20% of the trip price`);
    expect(history[1]).toContain(`${broker.name}'s commission locked at $`);
    expect(await messagesKeyed(`commission`)).toEqual([]);
  });

  it("keeps a row from before 0099 a share of KOS keeps, and a new one a share of the trip price (B42)", async () => {
    const staff = await makeStaff();
    const broker = await makeBroker({ rateBps: 2000 });
    const older = await bookedTrip(staff.actor, broker.brokerId);
    const newer = await bookedTrip(staff.actor, broker.brokerId);
    // Fuel lowers what KOS keeps, never the trip price.
    for (const t of [older, newer]) {
      await inTransaction((tx) => tx.insert(tripCosts).values({ tripId: t.tripId, kind: "FUEL", amountCents: 10_000 }));
    }
    await inTransaction((tx) =>
      tx.update(commissions).set({ basis: "KOS_KEEPS" }).where(eq(commissions.tripId, older.tripId))
    );
    await complete(staff.actor, older.tripId);
    await complete(staff.actor, newer.tripId);

    const keeps = (await bases(older.tripId)).kosKeepsCents;
    expect(keeps).toBe((await tripPrice(older.tripId)) - 10_000);
    const [old] = await commissionRows(older.tripId);
    expect(old).toMatchObject({ basis: "KOS_KEEPS", amountCents: commissionAmountCents(keeps, 2000) });
    const [priced] = await commissionRows(newer.tripId);
    expect(priced).toMatchObject({
      basis: "TRIP_PRICE",
      amountCents: commissionAmountCents(await tripPrice(newer.tripId), 2000),
    });
    // The words follow each row's basis.
    session.user = sessionOf(staff.userId, ["admin"]);
    const line = (await getTripPage(older.tripId)).card.whereItGoes.find((l) => l.kind === "COMMISSION");
    expect(line?.detail).toContain("20% of what KOS keeps");
  });

  it("works a cancelled trip's commission out on what was kept after the refund", async () => {
    const staff = await makeStaff(["admin", "superadmin"]);
    const broker = await makeBroker({ rateBps: 2000 });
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

    // The $400 went back: the commission is 20% of what was kept after it.
    const kept = await tripPrice(trip.tripId);
    expect(kept).toBe(TOTAL_CENTS - 40_000);
    session.user = sessionOf(staff.userId, ["admin"]);
    const board = await getCommissionsBoard();
    const line = board.brokers.find((b) => b.brokerId === broker.brokerId)?.lines.find((l) => l.tripId === trip.tripId);
    expect(line).toMatchObject({ state: "OWED", amountCents: commissionAmountCents(kept, 2000), payableOn: row.payableOn });
  });

  it("pays none on a Lost trip, and follows the trip to the broker it's moved to", async () => {
    const staff = await makeStaff();
    const first = await makeBroker({ rateBps: 2000 });
    const second = await makeBroker({ rateBps: 1000 });
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(staff.actor, boat.boatId);
    await assignToBroker(trip.tripId, first.brokerId);
    await runUseCase(reserveWithoutPayment, { tripId: trip.tripId, reason: "Pays on the day" }, staff.actor);
    expect((await commissionRows(trip.tripId)).map((r) => [r.brokerId, r.status, r.rateBps])).toEqual([
      [first.brokerId, "OWED", 2000],
    ]);

    // Taking a broker's trip moves commission: an admin can't.
    await expect(
      runUseCase(assignTrip, { tripId: trip.tripId, staffUserId: staff.userId }, staff.actor)
    ).rejects.toThrow("Only a super admin can move a trip or lead to or from a broker.");

    await assignToBroker(trip.tripId, second.brokerId);
    const moved = await commissionRows(trip.tripId);
    expect(moved.map((r) => [r.brokerId, r.status, r.rateBps])).toEqual([
      [first.brokerId, "CANCELLED", 2000],
      [second.brokerId, "OWED", 1000],
    ]);

    await runUseCase(markTripLost, { tripId: trip.tripId, reason: "NO_ANSWER" }, staff.actor);
    expect((await commissionRows(trip.tripId)).map((r) => r.status)).toEqual(["CANCELLED", "CANCELLED"]);
    const summaries = (await eventsOf(trip.tripId, EVENT_TYPES.COMMISSION_COMPUTED)).map((e) => e.summary);
    expect(summaries).toContain(`${first.name}'s commission cancelled: the trip was reassigned`);
    expect(summaries).toContain(`${second.name}'s commission cancelled: the trip was lost`);
  });

  it("never pays an admin, not even one with an outside broker record: the team doesn't earn", async () => {
    // An admin who also holds the broker role and an outside record with a rate, as an old role or a
    // flip could leave it.
    const admin = await makeStaff(["admin", "broker"]);
    const [record] = await inTransaction((tx) =>
      tx
        .insert(brokers)
        .values({ userId: admin.userId, name: `Admin ${unique("record")}`, isTeam: false, defaultCommissionBps: 2000 })
        .returning({ id: brokers.id, name: brokers.name })
    );
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(admin.actor, boat.boatId);
    expect((await tripRow(trip.tripId))?.staffUserId).toBe(admin.userId); // KOS's guest, the admin's who logged it
    await runUseCase(
      recordManualPayment,
      {
        tripId: trip.tripId,
        amountCents: TOTAL_CENTS,
        method: "ZELLE",
        receivedAt: new Date(),
        reference: unique("zelle"),
        idempotencyKey: unique("pay"),
      },
      admin.actor
    );
    expect(["RESERVED", "CONFIRMED"]).toContain((await tripRow(trip.tripId))?.stage);
    expect(await commissionRows(trip.tripId)).toEqual([]);
    // Their trip page has no commission line, and KOS keeps it all.
    session.user = sessionOf(admin.userId, ["admin", "broker"]);
    const page = await getTripPage(trip.tripId);
    session.user = null;
    expect(page.card.whereItGoes.some((l) => l.kind === "COMMISSION")).toBe(false);
    expect(page.economics?.commissionCents).toBe(0);
    expect(JSON.stringify(page)).not.toContain(record.name);

    // Nor are they anyone's broker: a guest linked to that record is KOS's, theirs who logs the trip.
    const other = await makeStaff();
    const client = await makeClient(record.id);
    const logged = await runUseCase(
      createTrip,
      {
        customer: { customerId: client.customerId },
        boats: [{ boatId: boat.boatId, ...tripWindow(40), guestCount: 6 }],
        channel: "PHONE",
      },
      other.actor
    );
    expect((await tripRow(logged.tripId))?.staffUserId).toBe(other.userId);

    // Moving it among admins moves no commission, so a plain admin may; completing it writes none.
    await runUseCase(assignTrip, { tripId: trip.tripId, staffUserId: other.userId }, admin.actor);
    await runUseCase(assignTrip, { tripId: trip.tripId, staffUserId: admin.userId }, other.actor);
    await complete(admin.actor, trip.tripId);
    expect(await commissionRows(trip.tripId)).toEqual([]);
    expect(await eventsOf(trip.tripId, EVENT_TYPES.COMMISSION_COMPUTED)).toEqual([]);
  });

  it("settles the old spreadsheet's fixed amount with the trip, so staff can pay it", async () => {
    const staff = await makeStaff(["admin", "superadmin"]);
    // An agent from the old spreadsheet: an outside record with no login, and a fixed amount still owed.
    const [agent] = await inTransaction((tx) =>
      tx
        .insert(brokers)
        .values({ name: `Agent ${unique("agent")}`, isTeam: false })
        .returning({ id: brokers.id, name: brokers.name })
    );
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(staff.actor, boat.boatId);
    await inTransaction((tx) =>
      tx.insert(commissions).values({
        tripId: trip.tripId,
        brokerId: agent.id,
        role: "BROUGHT",
        amountCents: 5_000,
        rateBps: null,
        status: "OWED",
      })
    );
    await runUseCase(
      recordManualPayment,
      {
        tripId: trip.tripId,
        amountCents: TOTAL_CENTS,
        method: "ZELLE",
        receivedAt: new Date(),
        reference: unique("zelle"),
        idempotencyKey: unique("pay"),
      },
      staff.actor
    );
    // Booked, and the admin's: left as it is, and nothing for anyone else.
    const booked = await commissionRows(trip.tripId);
    expect(booked.map((r) => [r.brokerId, r.status, r.amountCents, r.lockedAt])).toEqual([
      [agent.id, "OWED", 5_000, null],
    ]);

    const { at, endsAt } = await complete(staff.actor, trip.tripId);
    const [locked] = await commissionRows(trip.tripId);
    expect(locked).toMatchObject({
      status: "OWED",
      rateBps: null,
      amountCents: 5_000,
      lockedAt: at,
      payableOn: payoutDay(endsAt, NY),
    });
    expect((await eventsOf(trip.tripId, EVENT_TYPES.COMMISSION_COMPUTED)).map((e) => e.summary)).toEqual([
      `${agent.name}'s commission locked at $50.00, payable ${dayWords(locked.payableOn!)}`,
    ]);

    await runUseCase(
      payCommissions,
      { brokerId: agent.id, commissionIds: [locked.id], paidOn: locked.payableOn!, reference: null },
      staff.actor,
      { now: afternoonOf(locked.payableOn!) }
    );
    const [paid] = await commissionRows(trip.tripId);
    expect(paid).toMatchObject({ status: "PAID", paidVia: "ZELLE", amountCents: 5_000 });
  });

  it("keeps a paid commission when a super admin moves the trip to an admin, and writes none for them", async () => {
    const staff = await makeStaff(["admin", "superadmin"]);
    const broker = await makeBroker({ rateBps: 2000 });
    const trip = await bookedTrip(staff.actor, broker.brokerId);
    await complete(staff.actor, trip.tripId);
    const [row] = await commissionRows(trip.tripId);
    await runUseCase(
      payCommissions,
      { brokerId: broker.brokerId, commissionIds: [row.id], paidOn: row.payableOn!, reference: null },
      staff.actor,
      { now: afternoonOf(row.payableOn!) }
    );
    const [paid] = await commissionRows(trip.tripId);

    await runUseCase(assignTrip, { tripId: trip.tripId, staffUserId: staff.userId }, staff.actor);
    expect(await tripRow(trip.tripId)).toMatchObject({ staffUserId: staff.userId });
    expect(await commissionRows(trip.tripId)).toEqual([paid]);
  });
});

describe("Commission payouts", () => {
  it("pays an outside broker's locked commission by Zelle once it's payable, and only once", async () => {
    const staff = await makeStaff(["admin", "superadmin"]);
    const broker = await makeBroker({ rateBps: 2000 });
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
    const other = await makeBroker({ rateBps: 2000 });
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

  it("puts a team broker's older commission on the month's payroll list and pays it through payroll", async () => {
    const staff = await makeStaff(["admin", "superadmin"]);
    const broker = await makeBroker({ rateBps: 1000, isTeam: true });
    const boat = await makeBoat();
    const quoted = await makeQuotedTrip(staff.actor, boat.boatId);
    // A team record never earns now: no trip can be theirs.
    await linkClient((await tripRow(quoted.tripId))!.customerId, broker.brokerId);
    await expect(
      runUseCase(assignTrip, { tripId: quoted.tripId, staffUserId: broker.userId }, staff.actor)
    ).rejects.toThrow("Pick an admin, or the guest's own broker.");
    await linkClient((await tripRow(quoted.tripId))!.customerId, null);

    // One written before that, as the data kept it, on a trip since completed.
    const trip = await bookedTrip(staff.actor, (await makeBroker({ rateBps: 1000 })).brokerId);
    const { at, endsAt } = await complete(staff.actor, trip.tripId);
    await inTransaction((tx) =>
      tx.update(commissions).set({ brokerId: broker.brokerId }).where(eq(commissions.tripId, trip.tripId))
    );
    const [row] = await commissionRows(trip.tripId);
    expect(row).toMatchObject({ status: "OWED", lockedAt: at, payableOn: payoutDay(endsAt, NY) });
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
    const mine = await makeBroker({ rateBps: 2000 });
    const theirs = await makeBroker({ rateBps: 2000 });
    const done = await bookedTrip(staff.actor, mine.brokerId);
    await complete(staff.actor, done.tripId);
    const upcoming = await bookedTrip(staff.actor, mine.brokerId);
    await bookedTrip(staff.actor, theirs.brokerId);

    session.user = sessionOf(mine.userId, ["broker"]);
    const earnings = await getMyEarnings();
    expect(earnings?.broker).toEqual({ rateBps: 2000, notEarning: null, zelleContact: "3055550142" });
    expect(earnings?.lines.map((l) => [l.tripId, l.state])).toEqual([
      [done.tripId, "OWED"],
      [upcoming.tripId, "ESTIMATE"],
    ]);
    const [locked] = await commissionRows(done.tripId);
    expect(earnings?.totals.owedCents).toBe(locked.amountCents);
    expect(earnings?.totals.estimateCents).toBe(commissionAmountCents(await tripPrice(upcoming.tripId), 2000));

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

    // A team record, and an admin's outside one, earn nothing: no rate on their Earnings.
    const team = await makeBroker({ rateBps: 1000, isTeam: true });
    session.user = sessionOf(team.userId, ["broker"]);
    expect((await getMyEarnings())?.broker).toMatchObject({ rateBps: 1000, notEarning: "team" });
    const adminRecord = await makeBroker({ rateBps: 1000 });
    await inTransaction((tx) =>
      tx.update(users).set({ role: "admin,broker" }).where(eq(users.id, adminRecord.userId))
    );
    session.user = sessionOf(adminRecord.userId, ["admin", "broker"]);
    expect((await getMyEarnings())?.broker).toMatchObject({ rateBps: 1000, notEarning: "admin" });
    session.user = null;
  });
});

function formatDollars(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
