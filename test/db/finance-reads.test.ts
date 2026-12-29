import { and, eq, inArray, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { ownerAccounts, ownerPayouts, tripBoats, tripFigures, trips } from "@/database/schema";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { commissionLines, earnedByBroker } from "@/features/commissions/domain/commission-lines";
import { listCommissionLines } from "@/features/commissions/queries/commissions.reads";
import {
  balancesOwed,
  bookingsBySource,
  cashRows,
  commissionsPaidByBroker,
  sailTotals,
  sailTotalsBy,
  sailTrips,
  tripCostsByKind,
  unsailedMoney,
  type SailTotals,
} from "@/features/money/queries/finance.reads";
import { fleetLeaders } from "@/features/money/queries/financials.reads";
import { figuresBehind } from "@/features/money/queries/trip-figures.reads";
import { fulfillCheckoutFlow } from "@/features/payments/use-cases/fulfill-checkout.flow";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { startInstantBookFlow } from "@/features/payments/use-cases/start-instant-book.flow";
import { guestNumbers } from "@/features/people/queries/people.reads";
import { departures } from "@/features/reports/queries/today.reads";
import { loadTripMoneyFacts, loadTripMoneyInputs } from "@/features/trips/queries/trip-money.reads";
import { tripsNeedingWork } from "@/features/trips/queries/trips.reads";
import { cancelAndRefundFlow } from "@/features/trips/use-cases/cancel-and-refund.flow";
import { markTripLost } from "@/features/trips/use-cases/mark-trip-lost";
import { setTripCosts } from "@/features/trips/use-cases/set-trip-costs";
import {
  addDays,
  atLocalMinutes,
  DEFAULT_TIMEZONE,
  localDate,
  localMonth,
  monthDays,
  shiftMonth,
  type LocalDate,
  type LocalMonth,
} from "@/shared/domain/local-time";
import { sailsAt, tripSpan } from "@/shared/domain/trip-dates";
import { BOOKED_STAGES, MONEY_STAGES } from "@/shared/domain/values";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  cashFigures,
  isFleetTrip,
  isOverdue,
  keptCents,
  lostDisputeCents,
  moneyStanding,
  paidCents,
  receivedCents,
  refundedCents,
  sentToOwnersCents,
  sumCents,
  tripEconomics,
  tripMoney,
  type CashRow,
  type TripEconomics,
  type TripMoneyFacts,
} from "@/shared/money";
import {
  assignToBroker,
  DEPOSIT_CENTS,
  makeBoat,
  makeBroker,
  makeGuest,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  openCheckout,
  paidCommissionToday,
  payCheckoutSession,
  payInFull,
  RATE,
  refigure,
  TICKED,
  TOTAL_CENTS,
  tripBoatsOf,
  tripRow,
  unique,
} from "./setup";

/**
 * The finance reads add up trip_figures in SQL. Proved here against the
 * rules themselves: the trips each month holds are those shared/domain says
 * sail in it, and every sum equals shared/money's rules over their facts.
 */

/** The fixture boats are in Miami. */
const ZONE = DEFAULT_TIMEZONE;
const HOUR_MS = 3_600_000;

/** This file's trips sail in the month after next. */
const month = shiftMonth(localMonth(new Date(), ZONE), 2);
const { first, next } = monthDays(month);
const scope = { from: first, before: next };

/** Four hours from `minutes` after midnight on `day`, in Miami. */
function windowAt(day: LocalDate, minutes = 10 * 60) {
  const startsAt = atLocalMinutes(day, minutes, ZONE);
  return { startsAt, endsAt: new Date(startsAt.getTime() + 4 * HOUR_MS) };
}

const ECONOMICS = [
  "grossCents",
  "taxCents",
  "ownerPayCents",
  "captainCostCents",
  "addOnCostCents",
  "tripCostCents",
  "kosKeepsCents",
  "commissionCents",
  "stripeFeesCents",
  "kosNetCents",
] as const satisfies readonly (keyof TripEconomics)[];

/** What sailTotals should say for these trips, from their facts. */
function totalsOf(list: readonly TripMoneyFacts[]): SailTotals {
  const booked = list.filter((f) => BOOKED_STAGES.includes(f.stage));
  const cancelled = list.filter((f) => f.stage === "CANCELLED");
  const gross = (of: readonly TripMoneyFacts[]) =>
    sumCents(of.map((f) => tripEconomics(f).grossCents));
  const sums = Object.fromEntries(
    ECONOMICS.map((k) => [k, sumCents(list.map((f) => tripEconomics(f)[k]))])
  ) as Record<(typeof ECONOMICS)[number], number>;
  return {
    ...sums,
    trips: booked.length,
    cancelledTrips: cancelled.length,
    bookedCents: gross(booked),
    keptCents: gross(cancelled),
    commissionEstimated: list.some((f) => tripEconomics(f).commissionEstimated),
    paidCents: sumCents(booked.map((f) => moneyStanding(f).paidCents)),
    balanceCents: sumCents(list.map((f) => moneyStanding(f).balanceCents)),
  };
}

/** The rows' totals for each key that has trips, in the keys' order. */
function totalsByKey<K>(
  keys: readonly K[],
  rows: readonly { key: K; facts: TripMoneyFacts }[]
): (SailTotals & { key: K })[] {
  return keys.flatMap((key) => {
    const list = rows.filter((r) => r.key === key).map((r) => r.facts);
    return list.length > 0 ? [{ key, ...totalsOf(list) }] : [];
  });
}

/** What these trips' money says about money in, every row counted whatever its day. */
function cashOf(list: readonly TripMoneyFacts[]) {
  return {
    receivedCents: sumCents(list.map((f) => receivedCents(f))),
    refundedCents: sumCents(list.map((f) => refundedCents(f.refunds))),
    lostDisputeCents: sumCents(list.map((f) => lostDisputeCents(f.disputes))),
    netCents: sumCents(list.map((f) => paidCents(f))),
  };
}

const factsOf = async (ids: string[]) => [...(await loadTripMoneyFacts(db, ids)).values()];

/**
 * Every visible trip, booked or cancelled, that sails in these months by
 * shared/domain's own date (sailsAt, in the trip's zone): what the sums
 * should cover.
 */
async function sailingFacts(months: readonly LocalMonth[]) {
  const rows = await db
    .select({ id: trips.id, regionId: trips.regionId })
    .from(trips)
    .where(and(eq(trips.hiddenUntilPaid, false), inArray(trips.stage, [...MONEY_STAGES])));
  const regionOf = new Map(rows.map((r) => [r.id, r.regionId]));
  const inputs = await loadTripMoneyInputs(
    db,
    rows.map((r) => r.id)
  );
  return [...inputs.values()].flatMap(({ facts, timezone }) => {
    const at = sailsAt(facts.boats);
    const sailsOn = at ? localDate(at, timezone) : null;
    return sailsOn && months.includes(sailsOn.slice(0, 7))
      ? [{ facts, sailsOn, regionId: regionOf.get(facts.tripId) ?? null }]
      : [];
  });
}

let staff: StaffActor;
let fileStart: Date;
/** Every trip this file made. */
const made: string[] = [];
const fixture = { owners: "", deposit: "", cancelled: "", lost: "", quoted: "", lastDay: "" };

async function quotedTrip(window: { startsAt: Date; endsAt: Date }, ownerAccountId?: string) {
  const boat = await makeBoat({ ownerAccountId });
  const trip = await makeQuotedTrip(staff, boat.boatId, { window });
  made.push(trip.tripId);
  return trip;
}

beforeAll(async () => {
  fileStart = new Date();
  staff = (await makeStaff(["admin", "superadmin"])).actor;

  // Booked on an owner's boat, paid in full, with a captain and trip costs.
  const owners = await quotedTrip(windowAt(addDays(first, 2)), (await makeOwner()).ownerAccountId);
  await payInFull(staff, owners.tripId);
  await runUseCase(
    setTripCosts,
    {
      tripId: owners.tripId,
      costs: [
        {
          kind: "FUEL",
          tripBoatId: owners.tripBoatId,
          label: "Fuel",
          vendor: null,
          amountCents: 12_000,
        },
        { kind: "OTHER", tripBoatId: null, label: "Flowers", vendor: null, amountCents: 3_000 },
      ],
      captainCosts: [{ tripBoatId: owners.tripBoatId, cents: 25_000 }],
    },
    staff
  );

  // Booked on a KOS boat with only the deposit paid.
  const deposit = await quotedTrip(windowAt(addDays(first, 4)));
  await runUseCase(
    recordManualPayment,
    {
      tripId: deposit.tripId,
      amountCents: DEPOSIT_CENTS,
      method: "ZELLE",
      receivedAt: new Date(),
      reference: unique("zelle"),
      idempotencyKey: unique("pay"),
    },
    staff
  );

  // Cancelled, $100 kept.
  const cancelled = await quotedTrip(windowAt(addDays(first, 6)));
  const { paymentId } = await payInFull(staff, cancelled.tripId);
  await cancelAndRefundFlow(
    {
      tripId: cancelled.tripId,
      reason: "GUEST",
      notifyGuest: false,
      refundCents: TOTAL_CENTS - 10_000,
      sentPaymentIds: [paymentId],
      idempotencyKey: unique("cancel"),
    },
    staff
  );

  // Lost, and still quoted: in no sail figure.
  const lost = await quotedTrip(windowAt(addDays(first, 8)));
  await runUseCase(markTripLost, { tripId: lost.tripId, reason: "PRICE" }, staff);
  const quoted = await quotedTrip(windowAt(addDays(first, 10)));

  // 23:30 on the month's last day in Miami: already the next month in UTC.
  const lastDay = await quotedTrip(windowAt(addDays(next, -1), 23 * 60 + 30));
  await payInFull(staff, lastDay.tripId);

  Object.assign(fixture, {
    owners: owners.tripId,
    deposit: deposit.tripId,
    cancelled: cancelled.tripId,
    lost: lost.tripId,
    quoted: quoted.tripId,
    lastDay: lastDay.tripId,
  });
});

describe("sail figures", () => {
  it("place the trips sailing in the month, each with its own figures", async () => {
    expect(await figuresBehind(db)).toBe(0);
    const sailing = await sailingFacts([month]);
    const rows = await sailTrips(db, scope);
    const ids = rows.map((r) => r.tripId);
    expect([...ids].sort()).toEqual(sailing.map((s) => s.facts.tripId).sort());
    expect(ids).toEqual(
      expect.arrayContaining([fixture.owners, fixture.deposit, fixture.cancelled, fixture.lastDay])
    );
    expect(ids).not.toContain(fixture.lost);
    expect(ids).not.toContain(fixture.quoted);

    const expected = new Map(sailing.map((s) => [s.facts.tripId, s]));
    for (const row of rows) {
      const { facts, sailsOn } = expected.get(row.tripId)!;
      expect(row).toMatchObject({
        ...tripEconomics(facts),
        stage: facts.stage,
        sailsOn,
        isFleet: isFleetTrip(facts),
      });
      expect(row.boatNames.length).toBeGreaterThan(0);
    }
    expect(rows.find((r) => r.tripId === fixture.lastDay)?.sailsOn).toBe(addDays(next, -1));
  });

  it("add the month up as tripEconomics and moneyStanding do, whole, in a region, and by fleet and year", async () => {
    const sailing = await sailingFacts([month]);
    const totals = totalsOf(sailing.map((s) => s.facts));
    expect(await sailTotals(db, scope)).toEqual(totals);
    expect(totals.cancelledTrips).toBeGreaterThan(0);

    const inMiami = sailing.filter((s) => s.regionId === "miami");
    const miami = { ...scope, regionId: "miami" as const };
    expect((await sailTrips(db, miami)).map((r) => r.tripId).sort()).toEqual(
      inMiami.map((s) => s.facts.tripId).sort()
    );
    expect(await sailTotals(db, miami)).toEqual(totalsOf(inMiami.map((s) => s.facts)));

    expect(await sailTotalsBy(db, scope, "fleet")).toEqual(
      totalsByKey(
        [false, true],
        sailing.map((s) => ({ key: isFleetTrip(s.facts), facts: s.facts }))
      )
    );
    expect(await sailTotalsBy(db, scope, "year")).toEqual([{ key: month.slice(0, 4), ...totals }]);
  });

  it("split three months by the day each trip sails", async () => {
    const months = [shiftMonth(month, -1), month, shiftMonth(month, 1)];
    const sailing = await sailingFacts(months);
    const rows = await sailTotalsBy(
      db,
      { from: monthDays(months[0]).first, before: monthDays(months[2]).next },
      "month"
    );
    expect(rows).toEqual(
      totalsByKey(
        months,
        sailing.map((s) => ({ key: s.sailsOn.slice(0, 7), facts: s.facts }))
      )
    );
  });

  it("add trip costs up by kind to the trips' trip costs", async () => {
    const sailing = await sailingFacts([month]);
    const costs = await tripCostsByKind(db, scope);
    for (const fleet of [false, true]) {
      const facts = sailing.filter((s) => isFleetTrip(s.facts) === fleet).map((s) => s.facts);
      expect(sumCents(costs.filter((c) => c.isFleet === fleet).map((c) => c.cents))).toBe(
        totalsOf(facts).tripCostCents
      );
    }
    expect(costs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ isFleet: false, kind: "FUEL" }),
        expect.objectContaining({ isFleet: false, kind: "OTHER" }),
      ])
    );
  });
});

describe("fleet leaders", () => {
  it("give each boat sailing in the month its booked trips and what KOS keeps from it", async () => {
    const leaders = await fleetLeaders(db, scope);
    const leaderOf = async (tripId: string) => {
      const [boat] = await tripBoatsOf(tripId);
      return leaders.find((l) => l.boatId === boat.boatId);
    };
    for (const tripId of [fixture.owners, fixture.cancelled]) {
      const [facts] = await factsOf([tripId]);
      expect(await leaderOf(tripId)).toMatchObject({
        trips: BOOKED_STAGES.includes(facts.stage) ? 1 : 0,
        kosKeepsCents: tripEconomics(facts).kosKeepsCents,
      });
    }
    // Lost, and still quoted: not sailing.
    expect(await leaderOf(fixture.lost)).toBeUndefined();
    expect(await leaderOf(fixture.quoted)).toBeUndefined();
  });
});

describe("balances owed", () => {
  it("list the booked trips that owe, with what isOverdue needs", async () => {
    const now = new Date();
    const booked = await db
      .select({ id: trips.id })
      .from(trips)
      .where(and(eq(trips.hiddenUntilPaid, false), inArray(trips.stage, [...BOOKED_STAGES])));
    const facts = await loadTripMoneyFacts(
      db,
      booked.map((t) => t.id)
    );
    const rows = await balancesOwed(db, {});
    expect(rows.map((r) => r.tripId).sort()).toEqual(
      booked
        .filter((t) => moneyStanding(facts.get(t.id)!).balanceCents > 0)
        .map((t) => t.id)
        .sort()
    );
    for (const r of rows) {
      const today = localDate(now, r.timezone);
      const money = tripMoney(facts.get(r.tripId)!, today);
      expect({ ...r, overdue: isOverdue({ ...r, today }) }).toMatchObject({
        balanceCents: money.balanceCents,
        dueDate: money.dueDate,
        overdue: money.overdue,
      });
    }
    expect(rows.find((r) => r.tripId === fixture.deposit)).toMatchObject({
      balanceCents: TOTAL_CENTS - DEPOSIT_CENTS,
      stage: "RESERVED",
      payLater: false,
    });
    expect((await balancesOwed(db, { regionId: "greece" })).map((r) => r.tripId)).not.toContain(
      fixture.deposit
    );
  });

  it("pick the balance reminder's trips, and every trip whose row is behind (R1)", async () => {
    const policy = await getPolicy(db);
    const owed = (await balancesOwed(db, {})).find((r) => r.tripId === fixture.deposit)!;
    const due = owed.dueDate!;
    const at = atLocalMinutes(addDays(due, -policy.balanceReminderDays), 10 * 60, owed.timezone);
    const keys = async () =>
      (await tripsNeedingWork(db, "balance", at, policy)).map((w) => w.dueKey);
    const reminder = `balance_reminder:${fixture.deposit}:${due}`;
    expect(await keys()).toContain(reminder);

    // A row that says nothing is owed, but is stamped: the trip is still loaded and its facts decide.
    await db
      .update(tripFigures)
      .set({ balanceCents: 0 })
      .where(eq(tripFigures.tripId, fixture.deposit));
    await db
      .update(trips)
      .set({ figuresStaleAt: sql`now()` })
      .where(eq(trips.id, fixture.deposit));
    expect(await keys()).toContain(reminder);
    await refigure(fixture.deposit);
  });

  it("judge a departure overdue by the zone its due date was cut in, as To collect does", async () => {
    // Noon UTC: already tomorrow on Kiritimati, still today in Miami.
    const now = new Date(`${first}T12:00:00Z`);
    await db
      .update(tripFigures)
      .set({ timezone: "Pacific/Kiritimati", dueDate: localDate(now, ZONE) })
      .where(eq(tripFigures.tripId, fixture.deposit));
    const owed = (await balancesOwed(db, {})).find((r) => r.tripId === fixture.deposit)!;
    expect(isOverdue({ ...owed, today: localDate(now, owed.timezone) })).toBe(true);
    const [boat] = await tripBoatsOf(fixture.deposit);
    const leaving = await departures(db, boat.startsAt, new Date(boat.startsAt.getTime() + 1), now);
    expect(leaving.find((d) => d.tripId === fixture.deposit)).toMatchObject({ overdue: true });
    await refigure(fixture.deposit);
  });

  it("say a departure's balance is clearing while a bank payment that covers it is on its way", async () => {
    // Booked on the deposit, as fixture.deposit is; then the guest pays the rest by bank debit.
    const trip = await quotedTrip(windowAt(addDays(first, 18)));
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
    const { sessionId } = await openCheckout(trip.tripId, (await makeGuest()).actor, "BALANCE");
    payCheckoutSession(sessionId, { bankDebit: "clearing" });
    expect(await fulfillCheckoutFlow(sessionId, "webhook")).toMatchObject({
      kind: "recorded",
      reserve: "clearing",
    });

    // Both still owe the same balance: clearing isn't paid. Only this one's is on its way.
    const balanceCents = TOTAL_CENTS - DEPOSIT_CENTS;
    const [ordinary] = await tripBoatsOf(fixture.deposit);
    const [boat] = await tripBoatsOf(trip.tripId);
    const leaving = await departures(
      db,
      ordinary.startsAt,
      new Date(boat.startsAt.getTime() + 1),
      new Date()
    );
    expect(leaving.find((d) => d.tripId === trip.tripId)).toMatchObject({
      balanceCents,
      clearing: true,
    });
    expect(leaving.find((d) => d.tripId === fixture.deposit)).toMatchObject({
      balanceCents,
      clearing: false,
    });
  });
});

describe("guest numbers", () => {
  it("add up each guest's booked trips at their totals", async () => {
    const guestOf = async (tripId: string) => (await tripRow(tripId))!.customerId;
    const deposit = await guestOf(fixture.deposit);
    const cancelled = await guestOf(fixture.cancelled);
    const numbers = await guestNumbers(db, [deposit, cancelled], new Date());
    const [facts] = await factsOf([fixture.deposit]);
    expect(numbers.get(deposit)).toMatchObject({
      trips: 1,
      bookedCents: moneyStanding(facts).totalCents,
    });
    expect(numbers.has(cancelled)).toBe(false);
  });
});

describe("money in", () => {
  it("counts the rows paidCents counts, by the day they moved", async () => {
    const visible = await db
      .select({ id: trips.id })
      .from(trips)
      .where(eq(trips.hiddenUntilPaid, false));
    expect(cashFigures(await cashRows(db, {}))).toEqual(
      cashOf(await factsOf(visible.map((t) => t.id)))
    );

    // Every payment and refund of this file's trips moved since it began; nothing else did. Up to
    // now only: other files on the branch move money with the clock set ahead.
    const mine = cashOf(await factsOf(made));
    expect(mine.refundedCents).toBe(TOTAL_CENTS - 10_000);
    const sinceStart = { from: fileStart, before: new Date() };
    expect(cashFigures(await cashRows(db, sinceStart))).toEqual(mine);
    expect(cashFigures(await cashRows(db, { ...sinceStart, regionId: "miami" }))).toEqual(mine);
    expect(cashFigures(await cashRows(db, { ...sinceStart, regionId: "greece" }))).toEqual(
      cashOf([])
    );
  });
});

describe("unsailed money", () => {
  it("holds what guests paid for trips still to sail, less what their owners were sent", async () => {
    const now = new Date();
    const before = await unsailedMoney(db, now);

    // A direct deposit owner's boat paid in full by card: their share is split off and held.
    const { ownerAccountId } = await makeOwner();
    await inTransaction((tx) =>
      tx
        .update(ownerAccounts)
        .set({
          payoutMethod: "STRIPE",
          zelleContact: null,
          stripeAccountId: `acct_${unique("dd").replaceAll("-", "")}`,
          stripePayoutsEnabled: true,
          stripeBankLast4: "4421",
          directDepositSince: new Date(Date.now() - 24 * HOUR_MS),
        })
        .where(eq(ownerAccounts.id, ownerAccountId))
    );
    const trip = await quotedTrip(windowAt(addDays(first, 12)), ownerAccountId);
    const { sessionId } = await openCheckout(trip.tripId, (await makeGuest()).actor, "FULL");
    payCheckoutSession(sessionId);
    expect(await fulfillCheckoutFlow(sessionId, "return")).toMatchObject({ kind: "recorded" });
    const split = await db
      .select({ status: ownerPayouts.status, amountCents: ownerPayouts.amountCents })
      .from(ownerPayouts)
      .where(eq(ownerPayouts.tripBoatId, trip.tripBoatId));
    expect(split).toEqual([{ status: "HELD", amountCents: RATE.ownerNetCents }]);

    const after = await unsailedMoney(db, now);
    expect(after.trips - before.trips).toBe(1);
    expect(after.keptCents - before.keptCents).toBe(TOTAL_CENTS);
    expect(sentToOwnersCents(after.payouts) - sentToOwnersCents(before.payouts)).toBe(
      RATE.ownerNetCents
    );

    // The whole figure, from the facts of every booked trip that hasn't ended.
    const booked = await db
      .select({ id: trips.id })
      .from(trips)
      .where(and(eq(trips.hiddenUntilPaid, false), inArray(trips.stage, [...BOOKED_STAGES])));
    const toSail = (await factsOf(booked.map((t) => t.id))).filter((f) => {
      const end = tripSpan(f.boats)?.lastEndAt;
      return end !== undefined && end > now;
    });
    const payouts = await db
      .select({
        status: ownerPayouts.status,
        amountCents: ownerPayouts.amountCents,
        reversedCents: ownerPayouts.reversedCents,
      })
      .from(ownerPayouts)
      .innerJoin(tripBoats, eq(tripBoats.id, ownerPayouts.tripBoatId))
      .where(
        inArray(
          tripBoats.tripId,
          toSail.map((f) => f.tripId)
        )
      );
    expect(after).toMatchObject({
      trips: toSail.length,
      keptCents: sumCents(toSail.map((f) => keptCents(f))),
    });
    expect(sentToOwnersCents(after.payouts)).toBe(sentToOwnersCents(payouts));
  });
});

describe("bookings and commissions", () => {
  it("count booked trips by the day they were booked", async () => {
    const booked = await db
      .select({ id: trips.id })
      .from(trips)
      .where(and(inArray(trips.id, made), inArray(trips.stage, [...BOOKED_STAGES])));
    expect(booked.length).toBeGreaterThan(0);
    // makeQuotedTrip takes them by phone; what their guests pay is tripEconomics' gross.
    const grossCents = sumCents(
      (await factsOf(booked.map((t) => t.id))).map((f) => tripEconomics(f).grossCents)
    );
    expect(grossCents).toBeGreaterThan(0);
    const phone = [{ source: "PHONE", trips: booked.length, grossCents }];
    // Booked since this file began, up to now: other files on the branch book trips with the
    // clock set ahead, and those aren't this file's.
    const sinceStart = { from: fileStart, before: new Date() };
    expect(await bookingsBySource(db, sinceStart)).toEqual(phone);
    expect(await bookingsBySource(db, { from: fileStart, before: fileStart })).toEqual([]);
    // The fixture boats are in Miami.
    expect(await bookingsBySource(db, { ...sinceStart, regionId: "miami" })).toEqual(phone);
    expect(await bookingsBySource(db, { ...sinceStart, regionId: "greece" })).toEqual([]);
  });

  it("count a booked trip whose figures aren't worked out yet, with no gross", async () => {
    const trip = await quotedTrip(windowAt(addDays(first, 16)));
    await payInFull(staff, trip.tripId);
    const [facts] = await factsOf([trip.tripId]);
    const phone = async () =>
      (await bookingsBySource(db, { from: fileStart })).find((r) => r.source === "PHONE")!;
    const before = await phone();

    await db.delete(tripFigures).where(eq(tripFigures.tripId, trip.tripId));
    expect(await phone()).toEqual({
      source: "PHONE",
      trips: before.trips,
      grossCents: before.grossCents - tripEconomics(facts).grossCents,
    });
    await refigure(trip.tripId);
    expect(await phone()).toEqual(before);
  });

  it("sum commissions paid in the period by broker", async () => {
    const broker = await makeBroker();
    await paidCommissionToday(staff, broker.brokerId, 12_345);
    const paid = await commissionsPaidByBroker(db, { from: fileStart });
    expect(paid.filter((p) => p.brokerId === broker.brokerId)).toEqual([
      { brokerId: broker.brokerId, cents: 12_345 },
    ]);
    const earlier = await commissionsPaidByBroker(db, { before: fileStart });
    expect(earlier.map((p) => p.brokerId)).not.toContain(broker.brokerId);
    // By the region of the trip it was earned on: a Miami boat's.
    const inRegion = async (regionId: "miami" | "greece") =>
      (await commissionsPaidByBroker(db, { from: fileStart, regionId })).filter(
        (p) => p.brokerId === broker.brokerId
      );
    expect(await inRegion("miami")).toEqual([{ brokerId: broker.brokerId, cents: 12_345 }]);
    expect(await inRegion("greece")).toEqual([]);
  });

  it("earn commission by broker on the trips sailing, adding up to their commissions", async () => {
    const broker = await makeBroker({ rateBps: 1000 });
    const trip = await quotedTrip(windowAt(addDays(first, 12)));
    await assignToBroker(trip.tripId, broker.brokerId);
    await payInFull(staff, trip.tripId);
    const [facts] = await factsOf([trip.tripId]);
    const { commissionCents } = tripEconomics(facts);
    expect(commissionCents).toBeGreaterThan(0);

    const lines = commissionLines(await listCommissionLines(db, { sail: scope }), new Date());
    const earned = earnedByBroker(lines);
    expect(earned.get(broker.brokerId)).toEqual({ earnedCents: commissionCents, estimated: true });
    expect(sumCents([...earned.values()].map((e) => e.earnedCents))).toBe(
      (await sailTotals(db, scope)).commissionCents
    );

    // A trip with no figures yet is in neither, all time too.
    await db.delete(tripFigures).where(eq(tripFigures.tripId, trip.tripId));
    const allTime = earnedByBroker(
      commissionLines(await listCommissionLines(db, { sail: {} }), new Date())
    );
    expect(allTime.has(broker.brokerId)).toBe(false);
    expect(sumCents([...allTime.values()].map((e) => e.earnedCents))).toBe(
      (await sailTotals(db, {})).commissionCents
    );
    await refigure(trip.tripId);
  });
});

describe("hidden trips", () => {
  it("leave an Instant Book trip still in checkout out of every figure", async () => {
    const now = new Date();
    const order = (a: CashRow, b: CashRow) =>
      `${a.source}${a.state}${a.kind}` < `${b.source}${b.state}${b.kind}` ? -1 : 1;
    const figures = async () => ({
      cash: (await cashRows(db, {})).sort(order),
      sailing: await sailTotals(db, scope),
      owed: await balancesOwed(db, {}),
      unsailed: await unsailedMoney(db, now),
      booked: await bookingsBySource(db, {}),
    });
    const before = await figures();

    const boat = await makeBoat({ instantBook: true });
    const started = await startInstantBookFlow(
      {
        boat: { boatId: boat.boatId, ...windowAt(addDays(first, 14)), guestCount: 4 },
        addOns: [],
        expectedTotalCents: TOTAL_CENTS,
        option: "FULL",
        terms: TICKED,
      },
      (await makeGuest()).actor
    );
    made.push(started.tripId);
    expect((await tripRow(started.tripId))!.hiddenUntilPaid).toBe(true);
    expect(await figures()).toEqual(before);
  });
});
