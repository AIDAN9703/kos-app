import { eq, inArray } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  commissions,
  disputes,
  ownerAccounts,
  payments,
  refunds,
  tripBoats,
  tripCosts,
  tripLines,
  trips,
} from "@/database/schema";
import { localDate } from "@/shared/domain/local-time";
import { tripSpan } from "@/shared/domain/trip-dates";
import {
  hasOpenDispute,
  paidCents,
  type PayoutHoldFacts,
  type TripMoneyFacts,
} from "@/shared/money";
import { tripTimezoneSql, uniqueIds } from "./trip-sql";

/** Each row under its trip, in the order it came, without the trip id. */
function byTrip<R extends { tripId: string }>(rows: readonly R[]): Map<string, Omit<R, "tripId">[]> {
  const out = new Map<string, Omit<R, "tripId">[]>();
  for (const { tripId, ...row } of rows) {
    const list = out.get(tripId);
    if (list) list.push(row);
    else out.set(tripId, [row]);
  }
  return out;
}

/**
 * The one loader of money facts: lines, payments, refunds, disputes, boats,
 * costs, commissions and the schedule, per trip, with the trip's time zone
 * (the stored figures need it; the facts don't carry it). Payments, payouts
 * and reports import it. Trips that don't exist are left out of the map.
 *
 * Boats include dropped ones (their owner pay is still decided). The
 * schedule's first start is the first boat still on the trip, as a date in
 * the trip's time zone. Queries run one after another: `q` may be a
 * transaction, and one connection runs one query at a time.
 */
export async function loadTripMoneyInputs(
  q: Queryable,
  tripIds: string[]
): Promise<Map<string, { facts: TripMoneyFacts; timezone: string }>> {
  const ids = uniqueIds(tripIds);
  const out = new Map<string, { facts: TripMoneyFacts; timezone: string }>();
  if (ids.length === 0) return out;

  const tripRows = await q
    .select({
      id: trips.id,
      stage: trips.stage,
      serviceFeeBps: trips.serviceFeeBps,
      closedAt: trips.closedAt,
      depositBps: trips.depositBps,
      balanceDueDays: trips.balanceDueDays,
      balanceDueOn: trips.balanceDueOn,
      payLaterSetAt: trips.payLaterSetAt,
      timezone: tripTimezoneSql,
    })
    .from(trips)
    .where(inArray(trips.id, ids));
  if (tripRows.length === 0) return out;

  const lineRows = await q
    .select({
      tripId: tripLines.tripId,
      kind: tripLines.kind,
      amountCents: tripLines.amountCents,
      tripBoatId: tripLines.tripBoatId,
      kosCostCents: tripLines.kosCostCents,
      refundId: tripLines.refundId,
    })
    .from(tripLines)
    .where(inArray(tripLines.tripId, ids))
    .orderBy(tripLines.sortOrder, tripLines.createdAt);
  const paymentRows = await q
    .select({
      tripId: payments.tripId,
      id: payments.id,
      amountCents: payments.amountCents,
      state: payments.state,
      method: payments.method,
      receivedAt: payments.receivedAt,
      stripeFeeCents: payments.stripeFeeCents,
    })
    .from(payments)
    .where(inArray(payments.tripId, ids))
    .orderBy(payments.createdAt);
  const refundRows = await q
    .select({
      tripId: payments.tripId,
      id: refunds.id,
      paymentId: refunds.paymentId,
      kind: refunds.kind,
      amountCents: refunds.amountCents,
      status: refunds.status,
      refundedAt: refunds.refundedAt,
      createdAt: refunds.createdAt,
    })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .where(inArray(payments.tripId, ids))
    .orderBy(refunds.createdAt);
  const disputeRows = await q
    .select({
      tripId: payments.tripId,
      id: disputes.id,
      paymentId: disputes.paymentId,
      amountCents: disputes.amountCents,
      status: disputes.status,
      closedAt: disputes.closedAt,
    })
    .from(disputes)
    .innerJoin(payments, eq(payments.id, disputes.paymentId))
    .where(inArray(payments.tripId, ids))
    .orderBy(disputes.openedAt);
  const boatRows = await q
    .select({
      tripId: tripBoats.tripId,
      tripBoatId: tripBoats.id,
      ownerAccountId: tripBoats.ownerAccountId,
      ownerIsHouse: ownerAccounts.isHouse,
      ownerPayCents: tripBoats.ownerPayCents,
      ownerPaySetAt: tripBoats.ownerPaySetAt,
      captainCostCents: tripBoats.captainCostCents,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
      removedAt: tripBoats.removedAt,
    })
    .from(tripBoats)
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, tripBoats.ownerAccountId))
    .where(inArray(tripBoats.tripId, ids))
    .orderBy(tripBoats.sortOrder, tripBoats.startsAt, tripBoats.id);
  const costRows = await q
    .select({
      tripId: tripCosts.tripId,
      kind: tripCosts.kind,
      amountCents: tripCosts.amountCents,
      tripBoatId: tripCosts.tripBoatId,
    })
    .from(tripCosts)
    .where(inArray(tripCosts.tripId, ids));
  const commissionRows = await q
    .select({
      tripId: commissions.tripId,
      brokerId: commissions.brokerId,
      amountCents: commissions.amountCents,
      status: commissions.status,
      rateBps: commissions.rateBps,
      basis: commissions.basis,
      lockedAt: commissions.lockedAt,
      payableOn: commissions.payableOn,
    })
    .from(commissions)
    .where(inArray(commissions.tripId, ids));

  const linesOf = byTrip(lineRows);
  const paymentsOf = byTrip(paymentRows);
  const refundsOf = byTrip(refundRows);
  const disputesOf = byTrip(disputeRows);
  const boatsOf = byTrip(boatRows);
  const costsOf = byTrip(costRows);
  const commissionsOf = byTrip(commissionRows);
  for (const t of tripRows) {
    const boats = boatsOf.get(t.id) ?? [];
    const span = tripSpan(boats);
    out.set(t.id, {
      timezone: t.timezone,
      facts: {
        tripId: t.id,
        stage: t.stage,
        serviceFeeBps: t.serviceFeeBps,
        closedAt: t.closedAt,
        lines: linesOf.get(t.id) ?? [],
        payments: paymentsOf.get(t.id) ?? [],
        refunds: refundsOf.get(t.id) ?? [],
        disputes: disputesOf.get(t.id) ?? [],
        boats,
        costs: costsOf.get(t.id) ?? [],
        commissions: commissionsOf.get(t.id) ?? [],
        schedule: {
          depositBps: t.depositBps,
          balanceDueDays: t.balanceDueDays,
          balanceDueOn: t.balanceDueOn,
          firstStartLocalDate: span ? localDate(span.firstStartAt, t.timezone) : null,
          payLater: t.payLaterSetAt !== null,
        },
      },
    });
  }
  return out;
}

/** Each trip's money facts: loadTripMoneyInputs without the time zone. */
export async function loadTripMoneyFacts(
  q: Queryable,
  tripIds: string[]
): Promise<Map<string, TripMoneyFacts>> {
  const inputs = await loadTripMoneyInputs(q, tripIds);
  return new Map([...inputs].map(([id, { facts }]) => [id, facts]));
}

/**
 * What payoutHold reads about one trip boat, from its trip's money facts. The
 * last refund is the latest SUCCEEDED refund of kind REFUND (a correction
 * never received anything, so it can't have been refunded), at when it was
 * given: the earlier of when it was made and when it went out. A hand refund
 * marked sent days after the cancel was given at the cancel, so owner pay
 * decided with the cancel stays decided.
 */
export function payoutHoldFactsFrom(
  facts: TripMoneyFacts,
  tripBoatId: string
): PayoutHoldFacts | null {
  const boat = facts.boats.find((b) => b.tripBoatId === tripBoatId);
  if (!boat) return null;
  const lastRefundAt = facts.refunds
    .filter((r) => r.kind === "REFUND" && r.status === "SUCCEEDED")
    .map((r) => (r.refundedAt && r.refundedAt.getTime() < r.createdAt.getTime() ? r.refundedAt : r.createdAt))
    .reduce<Date | null>(
      (max, at) => (max === null || at.getTime() > max.getTime() ? at : max),
      null
    );
  return {
    stage: facts.stage,
    tripClosedAt: facts.closedAt,
    boatRemovedAt: boat.removedAt,
    ownerPaySetAt: boat.ownerPaySetAt,
    boatEndsAt: boat.endsAt,
    tripPaidCents: paidCents(facts),
    lastRefundAt,
    hasOpenDispute: hasOpenDispute(facts.disputes),
  };
}

/** What payoutHold reads about each trip boat. Unknown ids are left out of the map. */
export async function loadPayoutHoldFacts(
  q: Queryable,
  tripBoatIds: string[]
): Promise<Map<string, PayoutHoldFacts>> {
  const ids = uniqueIds(tripBoatIds);
  const out = new Map<string, PayoutHoldFacts>();
  if (ids.length === 0) return out;
  const rows = await q
    .select({ id: tripBoats.id, tripId: tripBoats.tripId })
    .from(tripBoats)
    .where(inArray(tripBoats.id, ids));
  const facts = await loadTripMoneyFacts(
    q,
    rows.map((r) => r.tripId)
  );
  for (const r of rows) {
    const tripFacts = facts.get(r.tripId);
    const hold = tripFacts ? payoutHoldFactsFrom(tripFacts, r.id) : null;
    if (hold) out.set(r.id, hold);
  }
  return out;
}

/** The trip's facts, or null when it doesn't exist. */
export async function loadOneTripMoneyFacts(
  q: Queryable,
  tripId: string
): Promise<TripMoneyFacts | null> {
  return (await loadTripMoneyFacts(q, [tripId])).get(tripId) ?? null;
}
