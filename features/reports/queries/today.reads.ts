import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  boats,
  customers,
  ownerAccounts,
  ownerPayouts,
  payments,
  refunds,
  tripBoats,
  trips,
  users,
} from "@/database/schema";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { tripTimezoneSql } from "@/features/trips/queries/trip-sql";
import { localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { TripStage } from "@/shared/domain/values";
import { tripMoney } from "@/shared/money";
import type { DepartureFacts, MoneyMoveFacts } from "../domain/today";

/**
 * Today's reads (PORTALS 9.1): the boats leaving soon with what each still
 * needs, and the money that moved. Hidden Instant Book trips (still in
 * checkout) are in neither. Nothing here checks access.
 */

const DAY_MS = 86_400_000;
/** Departures are booked trips; a Completed one still shows on its own day. */
const DEPARTING: TripStage[] = ["RESERVED", "CONFIRMED", "COMPLETED"];

/**
 * Boats on booked trips starting between `from` and `to`, with the owner's
 * OK, the captain and the trip's money today. SQL takes the window; the
 * page keeps the local days it wants (domain/today.ts departureDays).
 */
export async function departures(
  q: Queryable,
  from: Date,
  to: Date,
  now: Date
): Promise<DepartureFacts[]> {
  const rows = await q
    .select({
      tripBoatId: tripBoats.id,
      tripId: trips.id,
      number: trips.number,
      stage: trips.stage,
      timezone: tripTimezoneSql,
      startsAt: tripBoats.startsAt,
      guestCount: tripBoats.guestCount,
      ownerConfirmedAt: tripBoats.ownerConfirmedAt,
      boatName: boats.name,
      customerName: customers.name,
      ownerIsHouse: ownerAccounts.isHouse,
      captainFirstName: users.firstName,
      captainName: users.name,
      captainEmail: users.email,
    })
    .from(trips)
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .innerJoin(tripBoats, eq(tripBoats.tripId, trips.id))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, tripBoats.ownerAccountId))
    .leftJoin(users, eq(users.id, tripBoats.captainUserId))
    .where(
      and(
        inArray(trips.stage, DEPARTING),
        eq(trips.hiddenUntilPaid, false),
        isNull(tripBoats.removedAt),
        gte(tripBoats.startsAt, from),
        lt(tripBoats.startsAt, to)
      )
    );
  if (rows.length === 0) return [];
  const facts = await loadTripMoneyFacts(
    q,
    rows.map((r) => r.tripId)
  );
  return rows.flatMap((r) => {
    const f = facts.get(r.tripId);
    if (!f) return [];
    const money = tripMoney(f, localDate(now, r.timezone));
    // "Capt. Luis": the captain's first name, as the chip says it.
    const captain = r.captainEmail
      ? r.captainFirstName?.trim() || r.captainName?.trim().split(/\s+/)[0] || r.captainEmail
      : null;
    return [
      {
        tripBoatId: r.tripBoatId,
        tripId: r.tripId,
        tripRef: formatTripRef(r.number),
        stage: r.stage,
        boatName: r.boatName,
        startsAt: r.startsAt,
        timezone: r.timezone,
        guestCount: r.guestCount,
        customerName: r.customerName,
        ownerIsHouse: r.ownerIsHouse,
        ownerOk: r.ownerConfirmedAt !== null,
        captainName: captain,
        balanceCents: money.balanceCents,
        overdue: money.overdue,
      },
    ];
  });
}

/** The window a 7-day list reads: a day of margin either side for time zones. */
export function departureWindow(now: Date, days: number): { from: Date; to: Date } {
  return {
    from: new Date(now.getTime() - DAY_MS),
    to: new Date(now.getTime() + (days + 1) * DAY_MS),
  };
}

/**
 * The newest money moves across the business, up to `limit` of each kind:
 * guest payments in (SUCCEEDED), refunds out (SUCCEEDED) and owner payouts
 * out (PAID, net of what was pulled back; a void row is negative).
 */
export async function recentMoneyMoves(q: Queryable, limit: number): Promise<MoneyMoveFacts[]> {
  const paid = await q
    .select({
      id: payments.id,
      at: payments.receivedAt,
      amountCents: payments.amountCents,
      option: payments.checkoutOption,
      method: payments.method,
      tripId: trips.id,
      number: trips.number,
      timezone: tripTimezoneSql,
    })
    .from(payments)
    .innerJoin(trips, eq(trips.id, payments.tripId))
    .where(
      and(
        eq(payments.state, "SUCCEEDED"),
        isNotNull(payments.receivedAt),
        eq(trips.hiddenUntilPaid, false)
      )
    )
    .orderBy(desc(payments.receivedAt), desc(payments.id))
    .limit(limit);
  const refunded = await q
    .select({
      id: refunds.id,
      at: refunds.refundedAt,
      createdAt: refunds.createdAt,
      amountCents: refunds.amountCents,
      kind: refunds.kind,
      reason: refunds.reason,
      tripId: trips.id,
      number: trips.number,
      timezone: tripTimezoneSql,
    })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .innerJoin(trips, eq(trips.id, payments.tripId))
    .where(and(eq(refunds.status, "SUCCEEDED"), eq(trips.hiddenUntilPaid, false)))
    // Newest by the moment the line shows (when it was refunded), as moneyLines sorts.
    .orderBy(desc(sql`coalesce(${refunds.refundedAt}, ${refunds.createdAt})`), desc(refunds.id))
    .limit(limit);
  const payouts = await q
    .select({
      id: ownerPayouts.id,
      at: ownerPayouts.paidAt,
      createdAt: ownerPayouts.createdAt,
      amountCents: ownerPayouts.amountCents,
      reversedCents: ownerPayouts.reversedCents,
      method: ownerPayouts.method,
      voidsPayoutId: ownerPayouts.voidsPayoutId,
      ownerName: ownerAccounts.name,
      tripId: trips.id,
      number: trips.number,
      timezone: tripTimezoneSql,
    })
    .from(ownerPayouts)
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, ownerPayouts.ownerAccountId))
    .innerJoin(tripBoats, eq(tripBoats.id, ownerPayouts.tripBoatId))
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .where(and(eq(ownerPayouts.status, "PAID"), eq(trips.hiddenUntilPaid, false)))
    // Newest by when it was paid: a direct deposit held for days is paid today.
    .orderBy(desc(sql`coalesce(${ownerPayouts.paidAt}, ${ownerPayouts.createdAt})`), desc(ownerPayouts.id))
    .limit(limit);

  return [
    ...paid.flatMap((p): MoneyMoveFacts[] =>
      p.at && p.method
        ? [
            {
              kind: "payment",
              id: p.id,
              at: p.at,
              timezone: p.timezone,
              tripId: p.tripId,
              tripRef: formatTripRef(p.number),
              amountCents: p.amountCents,
              option: p.option,
              method: p.method,
            },
          ]
        : []
    ),
    ...refunded.map(
      (r): MoneyMoveFacts => ({
        kind: "refund",
        id: r.id,
        at: r.at ?? r.createdAt,
        timezone: r.timezone,
        tripId: r.tripId,
        tripRef: formatTripRef(r.number),
        amountCents: r.amountCents,
        correction: r.kind === "CORRECTION",
        reason: r.reason,
      })
    ),
    ...payouts.map(
      (p): MoneyMoveFacts => ({
        kind: "payout",
        id: p.id,
        at: p.at ?? p.createdAt,
        timezone: p.timezone,
        tripId: p.tripId,
        tripRef: formatTripRef(p.number),
        amountCents: p.amountCents - p.reversedCents,
        method: p.method,
        ownerName: p.ownerName,
        isVoid: p.voidsPayoutId !== null,
      })
    ),
  ];
}
