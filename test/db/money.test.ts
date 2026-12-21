import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/database/client";
import { customers, ownerPayouts, refunds, trips } from "@/database/schema";
import type { RefundRow, ZelleRow } from "@/features/money/money.types";
import { payoutLines } from "@/features/owner-payouts/queries/payouts.reads";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { loadOneTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { cancelAndRefundFlow } from "@/features/trips/use-cases/cancel-and-refund.flow";
import { sendBalanceLink } from "@/features/trips/use-cases/send-balance-link";
import { csvAmount } from "@/shared/domain/csv";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { holdsAdminPortal } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import {
  cancellationOwnerShareCents,
  keptCents,
  paidCents,
  tripEconomics,
  tripTotalCents,
} from "@/shared/money";
import {
  DEPOSIT_CENTS,
  eventsOf,
  makeBoat,
  makeBroker,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  paidCommissionToday,
  RATE,
  TOTAL_CENTS,
  tripBoatsOf,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

/**
 * Money (PORTALS 9.9, wave 5) against a real database: To collect's Send the
 * balance link, To pay's Mark sent for an owner's Zelle, a guest's refund
 * paid back by hand (pending from the cancel until Mark sent, and never
 * counted as kept), and Financials' figures and CSV.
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
    can: (user: SessionUser, request: Parameters<typeof rolesCan>[1]) =>
      rolesCan(user.roles, request),
  };
});

const { getFinancials, getFinancialsCsv, getMoneyToCollect, getMoneyToPay, markHandRefundSent } =
  await import("@/features/money/money.data");
const { approveOwnerPayoutDetails, recordOwnerZellePayout } = await import(
  "@/features/owner-payouts/owner-payouts.data"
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
    isStaff: holdsAdminPortal(roles),
    isAdmin: roles.includes("admin"),
    isSuperAdmin: roles.includes("superadmin"),
    isBroker: roles.includes("broker"),
    isOwner: false,
    isCaptain: false,
    isCrew: false,
  };
}

/** Signs in a new admin, or a super admin with `roles` ["admin", "superadmin"]. */
async function asAdmin(roles: SessionUser["roles"] = ["admin"]) {
  const staff = await makeStaff(roles);
  session.user = sessionOf(staff.userId, roles);
  return staff;
}

afterEach(() => {
  session.user = null;
  vi.useRealTimers();
});

/** Moves the app's clock (Date only: the database and timers keep real time). */
function clockAt(at: Date) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at);
}

async function payByZelle(staff: StaffActor, tripId: string, amountCents: number) {
  return runUseCase(
    recordManualPayment,
    {
      tripId,
      amountCents,
      method: "ZELLE",
      receivedAt: new Date(),
      reference: unique("zelle"),
      idempotencyKey: unique("pay"),
    },
    staff
  );
}

describe("Money > To collect", () => {
  it("offers Send link when the guest can be reached, and sends the balance link from the row", async () => {
    const staff = await asAdmin();
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(30) });
    expect((await payByZelle(staff.actor, trip.tripId, DEPOSIT_CENTS)).reserve).toBe("reserved");

    const row = (await getMoneyToCollect()).groups
      .flatMap((g) => g.rows)
      .find((r) => r.tripId === trip.tripId);
    expect(row).toMatchObject({
      balanceCents: TOTAL_CENTS - DEPOSIT_CENTS,
      send: { email: true, sms: false },
    });

    // The button sends exactly what the row says it can.
    await runUseCase(sendBalanceLink, { tripId: trip.tripId, ...row!.send! }, staff.actor);
    const sent = await messagesKeyed(`balance_link:${trip.tripId}:`);
    expect(sent.map((m) => [m.channel, m.template, m.toAddress])).toEqual([
      ["EMAIL", "guest.balance_reminder", trip.customerEmail],
    ]);
    expect(await eventsOf(trip.tripId, EVENT_TYPES.BALANCE_LINK_SENT)).toHaveLength(1);
  });

  it("leaves only Copy pay link for a guest with no email or texts", async () => {
    const staff = await asAdmin();
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(31) });
    await payByZelle(staff.actor, trip.tripId, DEPOSIT_CENTS);
    const [t] = await db
      .select({ customerId: trips.customerId })
      .from(trips)
      .where(eq(trips.id, trip.tripId));
    await db
      .update(customers)
      .set({ email: null, phone: null })
      .where(eq(customers.id, t.customerId));

    const row = (await getMoneyToCollect()).groups
      .flatMap((g) => g.rows)
      .find((r) => r.tripId === trip.tripId);
    expect(row?.send).toBeNull();
  });
});

/** An owner's boat (paid by Zelle), booked and paid in full by Zelle, sailing in `days`. */
async function ownersTrip(staff: StaffActor, days: number) {
  const { ownerAccountId } = await makeOwner();
  const boat = await makeBoat({ ownerAccountId });
  const trip = await makeQuotedTrip(staff, boat.boatId, { window: tripWindow(days) });
  const paid = await payByZelle(staff, trip.tripId, TOTAL_CENTS);
  expect(["RESERVED", "CONFIRMED"]).toContain((await tripRow(trip.tripId))?.stage);
  return { ...trip, ownerAccountId, boatName: boat.name, zelleId: paid.paymentId };
}

describe("Money > To pay: Mark sent", () => {
  it("lists the owner's Zelle the day after the trip, and Mark sent records it and takes it off", async () => {
    const staff = await asAdmin(["admin", "superadmin"]);
    const trip = await ownersTrip(staff.actor, 2);
    const [tb] = await tripBoatsOf(trip.tripId);
    const dayAfter = new Date(tb.endsAt.getTime() + 20 * HOUR_MS);
    clockAt(dayAfter);

    const send = (await getMoneyToPay({ checkStripe: false })).groups.find(
      (g) => g.key === "ZELLE"
    );
    const row = send?.rows.find((r) => r.kind === "ZELLE" && r.tripBoatId === tb.id) as
      | ZelleRow
      | undefined;
    expect(row).toMatchObject({
      ownerAccountId: trip.ownerAccountId,
      amountCents: RATE.ownerNetCents,
      dueOn: localDate(dayAfter, NY),
      daysLate: 0,
      zelleContact: "owner@owners.test",
      approved: false,
    });

    // A Zelle no super admin has approved can't be recorded as sent to (B39).
    const zelle = {
      tripBoatId: tb.id,
      amountDollars: (RATE.ownerNetCents / 100).toFixed(2),
      method: "ZELLE",
      paidOn: localDate(dayAfter, NY),
      reference: "ZL-1042",
      notifyOwner: false,
    };
    await expect(recordOwnerZellePayout(trip.ownerAccountId, zelle)).rejects.toThrow(
      "Zelle first: it's new or changed since it was approved."
    );
    await approveOwnerPayoutDetails(trip.ownerAccountId, {
      seen: { zelleContact: "owner@owners.test", bankLast4: null },
    });
    const approved = (await getMoneyToPay({ checkStripe: false })).groups
      .flatMap((g) => g.rows)
      .find((r) => r.kind === "ZELLE" && r.tripBoatId === tb.id) as ZelleRow | undefined;
    expect(approved?.approved).toBe(true);

    // The one Zelle dialog records the payout through owner-payouts' door.
    await recordOwnerZellePayout(trip.ownerAccountId, {
      tripBoatId: tb.id,
      amountDollars: (RATE.ownerNetCents / 100).toFixed(2),
      method: "ZELLE",
      paidOn: localDate(dayAfter, NY),
      reference: "ZL-1042",
      notifyOwner: false,
    });
    const [payout] = await db.select().from(ownerPayouts).where(eq(ownerPayouts.tripBoatId, tb.id));
    expect(payout).toMatchObject({
      amountCents: RATE.ownerNetCents,
      method: "ZELLE",
      status: "PAID",
      reference: "ZL-1042",
    });

    const after = (await getMoneyToPay({ checkStripe: false })).groups.flatMap((g) => g.rows);
    expect(after.some((r) => r.kind === "ZELLE" && r.tripBoatId === tb.id)).toBe(false);
  });
});

describe("A guest's refund paid back by hand", () => {
  it("is pending from the cancel, never counted as kept, listed on To pay, and settled by Mark sent", async () => {
    const staff = await asAdmin(["admin", "superadmin"]);
    const trip = await ownersTrip(staff.actor, 20);

    // Cancel with the deposit's worth back, by Zelle, not sent yet; owner pay left to decide.
    const done = await cancelAndRefundFlow(
      {
        tripId: trip.tripId,
        reason: "GUEST",
        notifyGuest: true,
        refundCents: DEPOSIT_CENTS,
        sentPaymentIds: [],
        idempotencyKey: unique("cancel"),
      },
      staff.actor
    );
    expect(done.toSend).toEqual([
      {
        paymentId: trip.zelleId,
        amountCents: DEPOSIT_CENTS,
        method: "Zelle",
        refundId: expect.any(String),
      },
    ]);
    const refundId = done.toSend[0].refundId;
    const [pending] = await db.select().from(refunds).where(eq(refunds.id, refundId));
    expect(pending).toMatchObject({
      status: "PENDING",
      refundedAt: null,
      stripeRefundId: null,
      amountCents: DEPOSIT_CENTS,
    });

    // Paid still counts it (it hasn't gone out); kept, KOS keeps and the owner's share don't.
    const facts = await loadOneTripMoneyFacts(db, trip.tripId);
    if (!facts) throw new Error("no facts");
    expect(paidCents(facts)).toBe(TOTAL_CENTS);
    expect(keptCents(facts)).toBe(TOTAL_CENTS - DEPOSIT_CENTS);
    expect(tripEconomics(facts).grossCents).toBe(TOTAL_CENTS - DEPOSIT_CENTS);
    const [line] = await payoutLines(db, { tripBoatIds: [trip.tripBoatId] }, new Date());
    expect(line.suggestedAfterCancelCents).toBe(
      cancellationOwnerShareCents({
        ownerPayCents: RATE.ownerNetCents,
        totalBeforeCreditsCents: TOTAL_CENTS,
        keptCents: TOTAL_CENTS - DEPOSIT_CENTS,
      })
    );
    // Nothing is said to the guest about it until it's sent.
    expect(await messagesKeyed(`refund_issued:${refundId}`)).toHaveLength(0);

    // To pay: under Send by Zelle, with the owner's decision waiting beside it.
    const pay = await getMoneyToPay({ checkStripe: false });
    const row = pay.groups
      .flatMap((g) => g.rows)
      .find((r) => r.kind === "REFUND" && r.refundId === refundId) as RefundRow | undefined;
    expect(row).toMatchObject({
      tripRef: formatTripRef(trip.number),
      guestName: "Test Guest",
      method: "Zelle",
      amountCents: DEPOSIT_CENTS,
      daysWaiting: 0,
    });
    expect(pay.groups.find((g) => g.key === "ZELLE")?.rows).toContain(row);
    const decision = pay.groups
      .flatMap((g) => g.rows)
      .find((r) => r.kind === "DECISION" && r.tripBoatId === trip.tripBoatId);
    expect(decision).toMatchObject({
      why: "CANCELLED",
      suggestedCents: line.suggestedAfterCancelCents,
    });

    // A broker can't mark it sent, nor an admin, who sees it on To pay without Mark sent.
    session.user = sessionOf(staff.userId, ["broker"]);
    await expect(
      markHandRefundSent({ refundId, sentOn: localDate(new Date(), NY), notifyGuest: true })
    ).rejects.toBeInstanceOf(AccessDenied);
    session.user = sessionOf(staff.userId, ["admin"]);
    expect(await getMoneyToPay({ checkStripe: false })).toMatchObject({
      canRefund: false,
      canPayOwners: false,
    });
    await expect(
      markHandRefundSent({ refundId, sentOn: localDate(new Date(), NY), notifyGuest: true })
    ).rejects.toBeInstanceOf(AccessDenied);
    session.user = sessionOf(staff.userId, ["admin", "superadmin"]);

    // Mark sent: it went out today.
    expect(
      await markHandRefundSent({
        refundId,
        sentOn: localDate(new Date(), NY),
        reference: "Z-9",
        notifyGuest: true,
      })
    ).toEqual({ tripId: trip.tripId, amountCents: DEPOSIT_CENTS, alreadySent: false });
    const [sent] = await db.select().from(refunds).where(eq(refunds.id, refundId));
    expect(sent.status).toBe("SUCCEEDED");
    expect(sent.refundedAt).not.toBeNull();
    const after = await loadOneTripMoneyFacts(db, trip.tripId);
    if (!after) throw new Error("no facts");
    expect(paidCents(after)).toBe(TOTAL_CENTS - DEPOSIT_CENTS);
    // Kept doesn't move: it already left the refund out.
    expect(keptCents(after)).toBe(TOTAL_CENTS - DEPOSIT_CENTS);
    expect(tripTotalCents(after.lines)).toBe(tripTotalCents(facts.lines));
    expect(await messagesKeyed(`refund_issued:${refundId}`)).toHaveLength(1);
    const logged = (await eventsOf(trip.tripId, EVENT_TYPES.REFUND_ISSUED)).filter(
      (e) => (e.data as { markedSent?: boolean } | null)?.markedSent
    );
    expect(logged.map((e) => [e.summary, e.content])).toEqual([
      [`Refund sent by Zelle: $519.95`, "Confirmation Z-9"],
    ]);

    // A second click changes nothing and says nothing.
    expect(
      await markHandRefundSent({ refundId, sentOn: localDate(new Date(), NY), notifyGuest: true })
    ).toMatchObject({ alreadySent: true });
    expect(await messagesKeyed(`refund_issued:${refundId}`)).toHaveLength(1);
    const later = (await getMoneyToPay({ checkStripe: false })).groups.flatMap((g) => g.rows);
    expect(later.some((r) => r.kind === "REFUND" && r.refundId === refundId)).toBe(false);
  });

  it("records a part staff already sent as sent, with nothing left on To pay", async () => {
    const staff = await asAdmin(["admin", "superadmin"]);
    const trip = await ownersTrip(staff.actor, 21);
    const done = await cancelAndRefundFlow(
      {
        tripId: trip.tripId,
        reason: "WEATHER",
        notifyGuest: false,
        refundCents: DEPOSIT_CENTS,
        sentPaymentIds: [trip.zelleId],
        idempotencyKey: unique("cancel"),
      },
      staff.actor
    );
    expect(done).toMatchObject({ recordedCents: DEPOSIT_CENTS, toSend: [] });
    const rows = await db.select().from(refunds).where(eq(refunds.paymentId, trip.zelleId));
    expect(rows.map((r) => r.status)).toEqual(["SUCCEEDED"]);
    const pay = (await getMoneyToPay({ checkStripe: false })).groups.flatMap((g) => g.rows);
    expect(pay.some((r) => r.kind === "REFUND" && r.tripId === trip.tripId)).toBe(false);
  });
});

describe("Money > Financials and its CSV", () => {
  it("adds up each trip's figures from tripEconomics, splits the KOS fleet, and writes them to the CSV", async () => {
    const staff = await asAdmin();
    // Far ahead, so the month holds few other tests' trips.
    const owners = await ownersTrip(staff.actor, 400);
    const fleetBoat = await makeBoat();
    const fleet = await makeQuotedTrip(staff.actor, fleetBoat.boatId, { window: tripWindow(401) });
    await payByZelle(staff.actor, fleet.tripId, TOTAL_CENTS);

    const [tb] = await tripBoatsOf(owners.tripId);
    const month = localDate(tb.startsAt, NY).slice(0, 7);
    const financials = await getFinancials({ period: month });
    expect(financials.period).toEqual({ kind: "month", month });
    // An admin: no company block.
    expect(financials.company).toBeNull();
    if (financials.breakdown.grain !== "trip") throw new Error("a month lists its trips");
    const trips = financials.breakdown.trips;
    const ownersRow = trips.find((t) => t.tripId === owners.tripId);
    const fleetRow = trips.find((t) => t.tripId === fleet.tripId);
    if (!ownersRow || !fleetRow) throw new Error("the trips aren't in Financials");

    const econ = async (tripId: string) => {
      const f = await loadOneTripMoneyFacts(db, tripId);
      if (!f) throw new Error("no facts");
      return tripEconomics(f);
    };
    const o = await econ(owners.tripId);
    expect(ownersRow).toMatchObject({
      fleet: false,
      kosKeepsCents: o.kosKeepsCents,
      kosNetCents: o.kosNetCents,
    });
    expect(fleetRow).toMatchObject({
      fleet: true,
      kosKeepsCents: (await econ(fleet.tripId)).kosKeepsCents,
    });
    // The columns add up to all trips, and the trips to the statement; cancelled ones aren't counted.
    const { all, owners: ownersColumn, fleet: fleetColumn } = financials.statement;
    if (!ownersColumn || !fleetColumn) throw new Error("the month has both kinds of boat");
    expect(ownersColumn.kosKeepsCents + fleetColumn.kosKeepsCents).toBe(all.kosKeepsCents);
    expect(fleetColumn.ownerPayCents).toBe(0);
    expect(trips.reduce((n, t) => n + t.kosNetCents, 0)).toBe(all.kosNetCents);
    expect(all.trips).toBe(trips.filter((t) => !t.cancelled).length);

    const { fileName, csv } = await getFinancialsCsv({ period: month });
    expect(fileName).toBe(`kos-financials-${month}.csv`);
    const lines = csv.trimEnd().split("\r\n");
    expect(lines[0]).toBe(
      "Trip,Sails on,Booked on,Stage,Guest,Boats,Owners' boats or KOS fleet,Region,Source,Guest pays,Tax,Owner share,Captains,Add-on costs,Trip costs,KOS keeps,Commissions,Commission estimated,Stripe fees,KOS net"
    );
    const ownersLine = lines.find((l) => l.startsWith(`${formatTripRef(owners.number)},`));
    expect(ownersLine?.split(",").slice(-11)).toEqual([
      csvAmount(TOTAL_CENTS),
      csvAmount(o.taxCents),
      csvAmount(RATE.ownerNetCents),
      csvAmount(o.captainCostCents),
      csvAmount(o.addOnCostCents),
      csvAmount(o.tripCostCents),
      csvAmount(o.kosKeepsCents),
      csvAmount(o.commissionCents),
      "No",
      csvAmount(o.stripeFeesCents),
      csvAmount(o.kosNetCents),
    ]);
    expect(ownersLine).toContain(",Owners' boats,");
    expect(lines.find((l) => l.startsWith(`${formatTripRef(fleet.number)},`))).toContain(
      ",KOS fleet,"
    );
    expect(lines.at(-1)).toMatch(new RegExp(`^"Total, ${all.trips} trips?",`));
  });

  it("shows a super admin the company's take, and breaks a year down by month and all time by year", async () => {
    await asAdmin(["admin", "superadmin"]);
    const year = await getFinancials({ period: "2026" });
    expect(year.breakdown).toMatchObject({ grain: "month" });
    expect(year.breakdown.grain === "month" && year.breakdown.rows).toHaveLength(12);
    expect(year.company).toMatchObject({ canManage: true, entries: null });
    expect(year.company?.takeCents).toBe(
      year.statement.all.kosNetCents +
        (year.company?.incomeCents ?? 0) -
        (year.company?.overheadCents ?? 0)
    );
    const allTime = await getFinancials({ period: "all" });
    expect(allTime).toMatchObject({
      period: { kind: "all" },
      breakdown: { grain: "year" },
      boats: null,
    });
    // A bad period is this month, with its entries.
    const fallback = await getFinancials({ period: "soon" });
    expect(fallback.period.kind).toBe("month");
    expect(fallback.company?.entries).toEqual(expect.any(Array));
  });

  it("keeps a picked region's bookings and commissions paid to it, and leaves out what's held right now", async () => {
    const staff = await asAdmin();
    const period = localDate(new Date(), NY).slice(0, 7);
    const view = (region?: string) => getFinancials({ period, region });
    const [miamiBefore, greeceBefore] = [await view("miami"), await view("greece")];
    expect(miamiBefore).toMatchObject({ regionId: "miami", now: null });
    expect((await view()).now).not.toBeNull();

    // Booked now on a Miami boat, and a commission paid now on another.
    await ownersTrip(staff.actor, 402);
    const broker = await makeBroker();
    await paidCommissionToday(staff.actor, broker.brokerId, 12_345);

    const [miami, greece] = [await view("miami"), await view("greece")];
    expect(miami.sources.total - miamiBefore.sources.total).toBe(1);
    expect(greece.sources).toEqual(greeceBefore.sources);
    expect(miami.brokers.find((b) => b.brokerId === broker.brokerId)).toMatchObject({
      paidCents: 12_345,
    });
    expect(greece.brokers.some((b) => b.brokerId === broker.brokerId)).toBe(false);
  });

  it("is admins' only", async () => {
    const staff = await makeStaff();
    session.user = sessionOf(staff.userId, ["broker"]);
    await expect(getFinancialsCsv({ period: "2026-10" })).rejects.toBeInstanceOf(AccessDenied);
    await expect(getFinancials({})).rejects.toBeInstanceOf(AccessDenied);
    await expect(getMoneyToPay()).rejects.toBeInstanceOf(AccessDenied);
  });
});
