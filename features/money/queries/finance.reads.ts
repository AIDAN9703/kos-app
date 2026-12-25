import {
  and,
  asc,
  count,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  sql,
  type SQL,
  type SQLWrapper,
} from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { Queryable } from "@/database/client";
import {
  commissions,
  customers,
  disputes,
  ownerPayouts,
  payments,
  refunds,
  tripBoats,
  tripCosts,
  tripFigures,
  trips,
} from "@/database/schema";
import type { LocalDate } from "@/shared/domain/local-time";
import type { Period } from "@/shared/domain/period";
import {
  BOOKED_STAGES,
  MONEY_STAGES,
  type BookingSource,
  type PayoutStatus,
  type RegionId,
  type TripCostKind,
  type TripStage,
} from "@/shared/domain/values";
import type { CashRow, Cents, TripEconomics } from "@/shared/money";
import { payLaterSql } from "@/features/trips/queries/trip-sql";
import { boatNamesByTrip } from "./money.reads";

/**
 * The finance figures: SQL picks the trips and adds up what
 * trip_figures stored for them. It never multiplies by a rate, rounds, or
 * decides what an amount is: shared/money did that when it worked the row
 * out. Sums inner-join trip_figures, so a trip whose row is behind counts as
 * last stored and one with no row isn't placed at all; the doors print
 * figuresBehind (trip-figures.reads.ts) beside them. Hidden Instant Book trips
 * are in no figure. Not access-checked: the door decides who may see it.
 */

/** Which trips: those sailing (trip_figures.sails_on) in the period, all time with no ends. */
export interface SailScope extends Period {
  regionId?: RegionId;
}

/** The statement's lines over the trips in a scope. */
export interface SailTotals {
  /** Booked trips; cancelled ones are counted apart. */
  trips: number;
  cancelledTrips: number;
  /** Gross of the booked trips, of the cancelled ones (what was kept), and of both. */
  bookedCents: Cents;
  keptCents: Cents;
  grossCents: Cents;
  taxCents: Cents;
  ownerPayCents: Cents;
  captainCostCents: Cents;
  addOnCostCents: Cents;
  tripCostCents: Cents;
  kosKeepsCents: Cents;
  commissionCents: Cents;
  commissionEstimated: boolean;
  stripeFeesCents: Cents;
  kosNetCents: Cents;
  /** What the booked trips' guests have paid, and what they still owe. */
  paidCents: Cents;
  balanceCents: Cents;
}

const booked = inArray(trips.stage, [...BOOKED_STAGES]);
const cancelled = eq(trips.stage, "CANCELLED");
const visible = eq(trips.hiddenUntilPaid, false);

/** Σ column over the rows `where` keeps (all of them without it); 0 over none. */
const sumOf = (column: AnyPgColumn, where?: SQL) => {
  const filter = where ? sql` filter (where ${where})` : sql.empty();
  return sql<number>`coalesce(sum(${column})${filter}, 0)`.mapWith(Number);
};

const countOf = (where: SQL) => sql<number>`count(*) filter (where ${where})`.mapWith(Number);

const sailColumns: { [K in keyof SailTotals]: SQL<SailTotals[K]> } = {
  trips: countOf(booked),
  cancelledTrips: countOf(cancelled),
  bookedCents: sumOf(tripFigures.grossCents, booked),
  keptCents: sumOf(tripFigures.grossCents, cancelled),
  grossCents: sumOf(tripFigures.grossCents),
  taxCents: sumOf(tripFigures.taxCents),
  ownerPayCents: sumOf(tripFigures.ownerPayCents),
  captainCostCents: sumOf(tripFigures.captainCostCents),
  addOnCostCents: sumOf(tripFigures.addOnCostCents),
  tripCostCents: sumOf(tripFigures.tripCostCents),
  kosKeepsCents: sumOf(tripFigures.kosKeepsCents),
  commissionCents: sumOf(tripFigures.commissionCents),
  commissionEstimated: sql<boolean>`coalesce(bool_or(${tripFigures.commissionEstimated}), false)`,
  stripeFeesCents: sumOf(tripFigures.stripeFeesCents),
  kosNetCents: sumOf(tripFigures.kosNetCents),
  paidCents: sumOf(tripFigures.paidCents, booked),
  balanceCents: sumOf(tripFigures.balanceCents),
};

/**
 * The scope's trips: booked or cancelled, not hidden, sailing in the range, in the region. With
 * trip joined to trip_figures. A trip with no boat row has no sail day, so it sails in no scope,
 * all time included: the totals then add up to their months and years, and unsailedMoney lists a
 * booked one apart.
 */
export function sailing(s: SailScope): SQL | undefined {
  return and(
    visible,
    inArray(trips.stage, [...MONEY_STAGES]),
    isNotNull(tripFigures.sailsOn),
    s.from ? gte(tripFigures.sailsOn, s.from) : undefined,
    s.before ? lt(tripFigures.sailsOn, s.before) : undefined,
    s.regionId ? eq(trips.regionId, s.regionId) : undefined
  );
}

/** The day falls in [from, before); either end left out is unbounded. */
function between(day: SQLWrapper, o: { from?: Date; before?: Date }): SQL | undefined {
  return and(o.from ? gte(day, o.from) : undefined, o.before ? lt(day, o.before) : undefined);
}

/** The trips sailing in the scope, added up. */
export async function sailTotals(q: Queryable, scope: SailScope): Promise<SailTotals> {
  const [row] = await q
    .select(sailColumns)
    .from(tripFigures)
    .innerJoin(trips, eq(trips.id, tripFigures.tripId))
    .where(sailing(scope));
  return row;
}

/** What each grouping keys its rows by. */
export interface SailKeys {
  /** "YYYY-MM". */
  month: string;
  /** "YYYY". */
  year: string;
  /** Every counted boat is KOS's own. */
  fleet: boolean;
}

const sailKeys: { [K in keyof SailKeys]: SQL<SailKeys[K]> } = {
  month: sql<string>`to_char(${tripFigures.sailsOn}, 'YYYY-MM')`,
  year: sql<string>`to_char(${tripFigures.sailsOn}, 'YYYY')`,
  fleet: sql<boolean>`${tripFigures.isFleet}`,
};

/** The trips sailing in the scope, added up per month, year or fleet flag, in key order. */
export async function sailTotalsBy<K extends keyof SailKeys>(
  q: Queryable,
  scope: SailScope,
  by: K
): Promise<(SailTotals & { key: SailKeys[K] })[]> {
  const key = sailKeys[by];
  return q
    .select({ key, ...sailColumns })
    .from(tripFigures)
    .innerJoin(trips, eq(trips.id, tripFigures.tripId))
    .where(sailing(scope))
    .groupBy(key)
    .orderBy(key);
}

/** A trip in a scope, with what the statement lists and the CSV prints for it. */
export interface SailTripRow extends TripEconomics {
  tripId: string;
  number: number;
  stage: TripStage;
  customerName: string;
  /** Boats still on the trip first (boatNamesByTrip). */
  boatNames: string[];
  regionId: RegionId | null;
  source: BookingSource;
  bookedAt: Date | null;
  sailsOn: LocalDate | null;
  isFleet: boolean;
}

/** One row per trip in the scope, by the day it sails, then by number. */
export async function sailTrips(q: Queryable, scope: SailScope): Promise<SailTripRow[]> {
  const rows = await q
    .select({
      tripId: trips.id,
      number: trips.number,
      stage: trips.stage,
      customerName: customers.name,
      regionId: trips.regionId,
      source: trips.source,
      bookedAt: trips.bookedAt,
      sailsOn: tripFigures.sailsOn,
      isFleet: tripFigures.isFleet,
      grossCents: tripFigures.grossCents,
      taxCents: tripFigures.taxCents,
      ownerPayCents: tripFigures.ownerPayCents,
      captainCostCents: tripFigures.captainCostCents,
      addOnCostCents: tripFigures.addOnCostCents,
      tripCostCents: tripFigures.tripCostCents,
      kosKeepsCents: tripFigures.kosKeepsCents,
      commissionCents: tripFigures.commissionCents,
      commissionEstimated: tripFigures.commissionEstimated,
      stripeFeesCents: tripFigures.stripeFeesCents,
      kosNetCents: tripFigures.kosNetCents,
    })
    .from(tripFigures)
    .innerJoin(trips, eq(trips.id, tripFigures.tripId))
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .where(sailing(scope))
    .orderBy(asc(tripFigures.sailsOn), asc(trips.number));
  const names = await boatNamesByTrip(
    q,
    rows.map((r) => r.tripId)
  );
  return rows.map((r) => ({
    ...r,
    regionId: r.regionId as RegionId | null,
    boatNames: names.get(r.tripId) ?? [],
  }));
}

/** Trip costs over the trips in the scope, by fleet flag and kind. They add up to the scope's tripCostCents. */
export async function tripCostsByKind(
  q: Queryable,
  scope: SailScope
): Promise<{ isFleet: boolean; kind: TripCostKind; cents: Cents }[]> {
  return q
    .select({
      isFleet: tripFigures.isFleet,
      kind: tripCosts.kind,
      cents: sumOf(tripCosts.amountCents),
    })
    .from(tripCosts)
    .innerJoin(tripFigures, eq(tripFigures.tripId, tripCosts.tripId))
    .innerJoin(trips, eq(trips.id, tripCosts.tripId))
    .where(sailing(scope))
    .groupBy(tripFigures.isFleet, tripCosts.kind)
    .orderBy(asc(tripFigures.isFleet), asc(tripCosts.kind));
}

/** A booked trip that still owes, with what isOverdue needs. */
export interface BalanceRow {
  tripId: string;
  number: number;
  customerName: string;
  stage: TripStage;
  balanceCents: Cents;
  /** Bank payments on their way in. */
  clearingCents: Cents;
  dueDate: LocalDate | null;
  /** The zone dueDate was cut in: overdue is judged by today there. */
  timezone: string;
  payLater: boolean;
}

/** Booked trips that still owe, by number. */
export async function balancesOwed(
  q: Queryable,
  o: { regionId?: RegionId }
): Promise<BalanceRow[]> {
  return q
    .select({
      tripId: trips.id,
      number: trips.number,
      customerName: customers.name,
      stage: trips.stage,
      balanceCents: tripFigures.balanceCents,
      clearingCents: tripFigures.clearingCents,
      dueDate: tripFigures.dueDate,
      timezone: tripFigures.timezone,
      payLater: payLaterSql,
    })
    .from(tripFigures)
    .innerJoin(trips, eq(trips.id, tripFigures.tripId))
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .where(
      and(
        visible,
        booked,
        gt(tripFigures.balanceCents, 0),
        o.regionId ? eq(trips.regionId, o.regionId) : undefined
      )
    )
    .orderBy(asc(trips.number));
}

/**
 * Booked trips by source, by when they were booked (trip.booked_at), with
 * what their guests pay. Left-joined: a trip whose figures aren't worked out
 * yet still counts, with no gross.
 */
export async function bookingsBySource(
  q: Queryable,
  o: { from?: Date; before?: Date; regionId?: RegionId }
): Promise<{ source: BookingSource; trips: number; grossCents: Cents }[]> {
  return q
    .select({ source: trips.source, trips: count(), grossCents: sumOf(tripFigures.grossCents) })
    .from(trips)
    .leftJoin(tripFigures, eq(tripFigures.tripId, trips.id))
    .where(
      and(
        visible,
        booked,
        between(trips.bookedAt, o),
        o.regionId ? eq(trips.regionId, o.regionId) : undefined
      )
    )
    .groupBy(trips.source)
    .orderBy(asc(trips.source));
}

/**
 * Payments by the day received, refunds by the day sent (or made, while
 * pending), disputes by the day closed: each summed per value of the columns
 * cashFigures decides by. Any stage; never a hidden trip.
 */
export async function cashRows(
  q: Queryable,
  o: { from?: Date; before?: Date; regionId?: RegionId }
): Promise<CashRow[]> {
  const ofTrips = (day: SQLWrapper) =>
    and(visible, o.regionId ? eq(trips.regionId, o.regionId) : undefined, between(day, o));
  const refundDay = sql`coalesce(${refunds.refundedAt}, ${refunds.createdAt})`;
  const rows = await q
    .select({
      source: sql<string>`'PAYMENT'`,
      state: sql<string>`${payments.state}`,
      kind: sql<string | null>`null`,
      cents: sumOf(payments.amountCents),
    })
    .from(payments)
    .innerJoin(trips, eq(trips.id, payments.tripId))
    .where(ofTrips(payments.receivedAt))
    .groupBy(payments.state)
    .unionAll(
      q
        .select({
          source: sql<string>`'REFUND'`,
          state: sql<string>`${refunds.status}`,
          kind: sql<string | null>`${refunds.kind}`,
          cents: sumOf(refunds.amountCents),
        })
        .from(refunds)
        .innerJoin(payments, eq(payments.id, refunds.paymentId))
        .innerJoin(trips, eq(trips.id, payments.tripId))
        .where(ofTrips(refundDay))
        .groupBy(refunds.status, refunds.kind)
    )
    .unionAll(
      q
        .select({
          source: sql<string>`'DISPUTE'`,
          state: sql<string>`${disputes.status}`,
          kind: sql<string | null>`null`,
          cents: sumOf(disputes.amountCents),
        })
        .from(disputes)
        .innerJoin(payments, eq(payments.id, disputes.paymentId))
        .innerJoin(trips, eq(trips.id, payments.tripId))
        .where(ofTrips(disputes.closedAt))
        .groupBy(disputes.status)
    );
  return rows as CashRow[];
}

/** Guest money held for booked trips that haven't ended, and what has already gone to their owners. */
export interface UnsailedMoney {
  /** Booked trips whose boats haven't all come back, and what KOS has kept of their guests' money. */
  trips: number;
  keptCents: Cents;
  /** Booked trips with no boat still on them: in no other figure here. */
  noBoatTrips: number;
  noBoatCents: Cents;
  /** The owner payouts of the trips still to sail, summed by status, for sentToOwnersCents. */
  payouts: { status: PayoutStatus; amountCents: Cents; reversedCents: Cents }[];
}

/** Right now: what is held for trips still to sail (trip_figures.last_end_at after `now`). */
export async function unsailedMoney(q: Queryable, now: Date): Promise<UnsailedMoney> {
  const toSail = gt(tripFigures.lastEndAt, now);
  const noBoat = isNull(tripFigures.lastEndAt);
  const [held] = await q
    .select({
      trips: countOf(toSail),
      keptCents: sumOf(tripFigures.keptCents, toSail),
      noBoatTrips: countOf(noBoat),
      noBoatCents: sumOf(tripFigures.keptCents, noBoat),
    })
    .from(tripFigures)
    .innerJoin(trips, eq(trips.id, tripFigures.tripId))
    .where(and(visible, booked));
  const payouts = await q
    .select({
      status: ownerPayouts.status,
      amountCents: sumOf(ownerPayouts.amountCents),
      reversedCents: sumOf(ownerPayouts.reversedCents),
    })
    .from(ownerPayouts)
    .innerJoin(tripBoats, eq(tripBoats.id, ownerPayouts.tripBoatId))
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .innerJoin(tripFigures, eq(tripFigures.tripId, trips.id))
    .where(and(visible, booked, toSail))
    .groupBy(ownerPayouts.status)
    .orderBy(asc(ownerPayouts.status));
  return { ...held, payouts };
}

/** Commissions paid in the period, by broker; with a region, on that region's trips. */
export async function commissionsPaidByBroker(
  q: Queryable,
  o: { from?: Date; before?: Date; regionId?: RegionId }
): Promise<{ brokerId: string; cents: Cents }[]> {
  return q
    .select({ brokerId: commissions.brokerId, cents: sumOf(commissions.amountCents) })
    .from(commissions)
    .innerJoin(trips, eq(trips.id, commissions.tripId))
    .where(
      and(
        eq(commissions.status, "PAID"),
        between(commissions.paidAt, o),
        o.regionId ? eq(trips.regionId, o.regionId) : undefined
      )
    )
    .groupBy(commissions.brokerId)
    .orderBy(asc(commissions.brokerId));
}
